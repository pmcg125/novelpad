/**
 * 决策模型集成：正文审查 → Problems 诊断；冲突裁决；连接测试
 */
import * as vscode from "vscode";
import {
  DecisionProvider,
  assembleContext,
  resolveAttrConflict,
  reviewText,
  reviewToDiagnostics,
  type AttributeConflict,
  type Decider,
} from "@novelpad/core";
import type { ProjectStore } from "../store";
import { decisionCredentials } from "../features/creds-rules";
import { readDashScopeEnv, type DashScopeEnv } from "../features/dashscope-creds";
import { resolveEditor } from "../features/active-editor";
import type { LocalModels } from "../local-models/manager";

export const DECISION_CFG = {
  enabled: "novelpad.decision.enabled",
  backend: "novelpad.decision.backend",
  workspaceId: "novelpad.decision.workspaceId",
  model: "novelpad.decision.model",
} as const;

export class DecisionFeature implements vscode.Disposable {
  private readonly collection: vscode.DiagnosticCollection;
  private _provider: DecisionProvider | undefined;
  /**
   * 上一次读到的凭据。SecretStorage 是异步的，而 provider() 被同步调用
   * （continuation.decider 就在等它），所以这里缓存一份，由 refresh()
   * 在激活 / 配置变更时更新。
   */
  private env: DashScopeEnv = { apiKey: "", workspaceId: "", source: "none" };

  constructor(
    private readonly store: ProjectStore,
    private readonly secrets: vscode.SecretStorage,
    private readonly localModels: Pick<LocalModels, "decisionProvider" | "chooseAndDownload">,
  ) {
    this.collection = vscode.languages.createDiagnosticCollection("novelpad-decision");
  }

  /** 重新读凭据（激活时、改配置时、设完 Key 后调用） */
  async refresh(): Promise<void> {
    this.env = await readDashScopeEnv(this.secrets);
    this._provider = undefined;
  }

  get usesLocalModel(): boolean {
    return vscode.workspace.getConfiguration().get<string>(DECISION_CFG.backend, "local") !== "dashscope";
  }

  provider(): Decider | undefined {
    if (this.usesLocalModel) return this.localModels.decisionProvider();
    const creds = decisionCredentials({ apiKey: this.env.apiKey, workspaceId: this.env.workspaceId });
    if (!creds.usable) return undefined;

    this._provider ??= new DecisionProvider({
      workspaceId: creds.workspaceId,
      apiKey: creds.apiKey,
      model: vscode.workspace.getConfiguration().get<"decision-model" | "decision-model-preview">(DECISION_CFG.model, "decision-model"),
    });
    return this._provider;
  }

  async requestProvider(): Promise<Decider | undefined> {
    const decider = this.provider();
    if (decider) return decider;
    if (this.usesLocalModel) {
      await this.localModels.chooseAndDownload("decision");
      return this.provider();
    }
    this.promptKey();
    return undefined;
  }

  /** 缺什么就说什么，不要笼统说「需要 API Key」 */
  private promptKey(): void {
    const creds = decisionCredentials({ apiKey: this.env.apiKey, workspaceId: this.env.workspaceId });
    const target = creds.missing.includes("apiKey") ? undefined : DECISION_CFG.workspaceId;
    void vscode.window.showWarningMessage(creds.hint, "去设置").then((r) => {
      if (!r) return;
      // 缺 key 时走输入框（存 SecretStorage），缺空间 ID 才开设置页
      if (target === undefined) void vscode.commands.executeCommand("novelpad.rag.setApiKey");
      else void vscode.commands.executeCommand("workbench.action.openSettings", target);
    });
  }

  /** 审查当前章节：分段请求，结果进 Problems */
  async reviewActiveChapter(): Promise<void> {
    const project = this.store.project;
    if (!project) return void vscode.window.showWarningMessage("请先打开一部作品");

    // 只认章节文件（chapters/*.md）。用 resolveEditor 而不是 activeTextEditor：
    // 命令从命令面板触发时焦点已离开编辑器，activeTextEditor 会是 undefined
    //（与 LESSONS #25 同一个坑）。
    const editor = await resolveEditor((doc) => project.chapters.some((c) => c.path === doc.uri.fsPath));
    if (!editor) return void vscode.window.showWarningMessage("当前文件不是章节（chapters/*.md）");

    const decider = await this.requestProvider();
    if (!decider || this.store.project?.root !== project.root) return;
    const chapter = project.chapters.find((c) => c.path === editor.document.uri.fsPath);
    if (!chapter) return void vscode.window.showWarningMessage("当前文件不是章节（chapters/*.md）");

    const live = editor.document.getText();
    const fmEnd = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(live)?.[0].length ?? 0;
    const body = live.slice(fmEnd);
    const liveChapter = { ...chapter, content: body, wordCount: 0 };
    const ctx = assembleContext(project, { chapter: liveChapter });
    const lore = project.entities.filter((e) => e.kind !== "character").map((e) => `${e.name}：${e.summary ?? ""}`);

    // 按段落分批（每批 ≤ 1200 字），记录每批起始偏移用于定位诊断
    const paras = body.split(/(\n\s*\n)/);
    const batches: { text: string; start: number }[] = [];
    let buf = "";
    let start = 0;
    let pos = 0;
    for (const p of paras) {
      if (buf.length + p.length > 1200 && buf.trim()) {
        batches.push({ text: buf, start });
        buf = "";
        start = pos;
      }
      buf += p;
      pos += p.length;
    }
    if (buf.trim()) batches.push({ text: buf, start });

    this.collection.clear();
    let total = 0;
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "NovelPad 决策模型审查中", cancellable: true },
      async (progress, token) => {
        for (let i = 0; i < batches.length; i++) {
          if (token.isCancellationRequested) return;
          const b = batches[i]!;
          progress.report({ message: `${i + 1}/${batches.length}`, increment: 100 / batches.length });
          try {
            const v = await reviewText(decider, {
              text: b.text.replace(/<!--[\s\S]*?-->/g, ""),
              characters: ctx.characters.map((c) => ({ name: c.name, summary: c.summary, attrs: c.attrs, state: c.state })),
              pov: ctx.chapter.pov,
              lore,
            });
            const diags = reviewToDiagnostics(v);
            const uri = editor.document.uri;
            const base = fmEnd + b.start;
            // 定位到批内第一行
            const line = editor.document.positionAt(base).line;
            for (const d of diags) {
              const range = new vscode.Range(line, 0, line + Math.max(1, b.text.split("\n").length - 1), 0);
              const vd = new vscode.Diagnostic(range, d.message, d.severity === "error" ? vscode.DiagnosticSeverity.Error : d.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
              vd.source = "NovelPad · 决策";
              vd.code = d.rule;
              this.collection.set(uri, [...(this.collection.get(uri) ?? []), vd]);
              total++;
            }
          } catch (e) {
            void vscode.window.showErrorMessage(`审查第 ${i + 1} 段失败：${(e as Error).message}`);
          }
        }
      },
    );
    void vscode.window.setStatusBarMessage(`NovelPad 审查完成：${batches.length} 段，${total} 个提示`, 5000);
  }

  /** 清除决策诊断 */
  clear(): void {
    this.collection.clear();
  }

  /** 冲突裁决面板：解析选中的冲突文本 → 决策 */
  async resolveSelection(): Promise<void> {
    // 这条命令**必须**有选区（要解析选中文字里的多个版本），
    // 所以不能用记忆位置回落——从命令面板触发时没有选区是合理的。
    // 但提示要说清楚「先在编辑器里选中」，而不是笼统的「先选中一段」。
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      return void vscode.window.showInformationMessage("请在正文里选中一段冲突描述（含多个版本与来源），再执行这条命令");
    }
    const text = editor.document.getText(editor.selection);
    // 从「- 值【来源】」或「- **值**：说明【来源】」的行里抽版本
    const versions: AttributeConflict["versions"] = [];
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*[-*]\s+(?:\*\*)?([^：:*【]{1,40}?)(?:\*\*)?\s*[：:]?\s*(.*?)$/.exec(line);
      if (!m) continue;
      const value = m[1]!.trim();
      const rest = m[2] ?? "";
      const src = rest.match(/【([^】]+)】/)?.[1] ?? rest.match(/来源[:：]\s*([^\s，；]+)/)?.[1] ?? "";
      const rank = /助手/.test(rest) ? "assistant" : /用户/.test(rest) ? "user" : "unknown";
      if (value.length >= 1 && !/^(建议|未定|注)/.test(value)) versions.push({ value, source: src, rank, note: rest.replace(/【[^】]+】/g, "").trim().slice(0, 80) || undefined });
    }
    if (versions.length < 2) return void vscode.window.showWarningMessage(`没从选中文本里解析出 ≥2 个版本（识别到 ${versions.length} 个）`);

    const decider = await this.requestProvider();
    if (!decider) return;
    const local = this.usesLocalModel;

    const attr = (await vscode.window.showInputBox({ prompt: "属性名", value: "发长" })) ?? "属性";
    const entity = (await vscode.window.showInputBox({ prompt: "属于谁", value: this.store.project?.entities.find((e) => e.kind === "character")?.name ?? "" })) ?? "角色";
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `决策模型裁决「${entity} · ${attr}」` }, async () => {
      try {
        const v = await resolveAttrConflict(decider, { entity, attr, versions });
        const idx = parseInt(v.adopt.choice.replace("v", ""), 10);
        const chosen = versions[idx - 1];
        const auto = v.autoResolve.noul > 0.7;
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`## 冲突裁决：${entity} · ${attr}\n\n`);
        md.appendMarkdown(`**建议采用**：${chosen ? `「${chosen.value}」（${chosen.source || "来源未标注"}）` : "需重新确认"}\n\n`);
        md.appendMarkdown(local
          ? "本地模型建议 · 请人工确认\n\n"
          : `置信度 **${(v.adopt.confidence * 100).toFixed(0)}%** · 可信度 ${v.reliability.score.toFixed(1)}/3 · ${auto ? "✓ 可直接定稿" : "⚠ 建议人工复核"}\n\n`);
        md.appendMarkdown(local ? "| 版本 | 值 | 来源 |\n|---|---|---|\n" : "| 版本 | 值 | 来源 | 概率 |\n|---|---|---|---|\n");
        versions.forEach((ver, i) => {
          const p = v.adopt.probabilities[`v${i + 1}`] ?? 0;
          const probability = local ? "" : ` ${(p * 100).toFixed(1)}%${v.adopt.choice === `v${i + 1}` ? " ✓" : ""} |`;
          md.appendMarkdown(`| v${i + 1} | ${ver.value} | ${ver.source || "—"} |${probability}\n`);
        });
        md.appendMarkdown(`\n耗时 ${v.raw.latencyMs.toFixed(0)}ms · ${v.raw.usage.inputTokens} tokens`);
        const panel = vscode.window.createWebviewPanel("novelpad.decision", `裁决 · ${entity} · ${attr}`, vscode.ViewColumn.Beside, { enableScripts: false });
        panel.webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
          body{font-family:var(--vscode-font-family);padding:16px 20px;color:var(--vscode-foreground);line-height:1.7}
          table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid var(--vscode-panel-border);padding:4px 10px;text-align:left}
          th{background:var(--vscode-sideBar-background)}
        </style></head><body>${markdownToHtml(md.value)}</body></html>`;
      } catch (e) {
        void vscode.window.showErrorMessage(`裁决失败：${(e as Error).message}`);
      }
    });
  }

  dispose(): void {
    this.collection.dispose();
  }
}

/** 极简 markdown → html（表格 / 粗体 / 标题） */
export function markdownToHtml(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inTable = false;
  for (const raw of lines) {
    let line = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (line.startsWith("| ")) {
      if (/^\|\s*-+/.test(line)) continue;
      if (!inTable) {
        out.push("<table>");
        inTable = true;
        out.push("<tr>" + line.split("|").slice(1, -1).map((c) => `<th>${c.trim()}</th>`).join("") + "</tr>");
        continue;
      }
      out.push("<tr>" + line.split("|").slice(1, -1).map((c) => `<td>${c.trim()}</td>`).join("") + "</tr>");
      continue;
    }
    if (inTable) {
      out.push("</table>");
      inTable = false;
    }
    if (!line.trim()) continue;
    if (line.startsWith("## ")) out.push(`<h2>${line.slice(3)}</h2>`);
    else out.push(`<p>${line}</p>`);
  }
  if (inTable) out.push("</table>");
  return out.join("\n").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}
