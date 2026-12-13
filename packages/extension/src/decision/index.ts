/**
 * RAG + 决策 统一注册
 */
import { bodyUri } from "../features/manuscript";
import * as vscode from "vscode";
import { RagManager } from "../rag/manager";
import { DecisionFeature } from "./feature";
import { migrateKeyToSecret, promptDashScopeKey } from "../features/dashscope-creds";
import { LocalModels } from "../local-models/manager";
import { refreshStudio } from "../views/studio";
import type { ProjectStore } from "../store";
import type { ContinuationFeature } from "../copilot/continue";

export function registerRagAndDecision(
  context: vscode.ExtensionContext,
  store: ProjectStore,
  continuation: ContinuationFeature,
): { rag: RagManager; decision: DecisionFeature } {
  const localModels = new LocalModels(context);
  const rag = new RagManager(store, context.secrets, localModels);
  const decision = new DecisionFeature(store, context.secrets, localModels);

  continuation.rag = rag;
  continuation.decider = decision.provider();
  const refreshDecision = async () => {
    await decision.refresh();
    continuation.decider = decision.provider();
  };
  void refreshDecision();

  // 设置变化时刷新 decider
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("novelpad.decision") || e.affectsConfiguration("novelpad.rag")) {
        void refreshDecision();
        refreshStudio();
      }
    }),
  );

  const d: vscode.Disposable[] = [
    rag,
    decision,
    localModels,
    localModels.onDidChange(() => {
      continuation.decider = decision.provider();
      void rag.ensure();
      refreshStudio();
    }),
    vscode.commands.registerCommand("novelpad.localModels.manage", () => localModels.manage()),
    vscode.commands.registerCommand("novelpad.localModels.embedding", () => localModels.chooseAndDownload("embedding")),
    // 百炼 Key 存 SecretStorage（不进 settings.json、不被 Settings Sync 带走）
    vscode.commands.registerCommand("novelpad.rag.setApiKey", async () => {
      await promptDashScopeKey(context.secrets);
      await decision.refresh();
      continuation.decider = decision.provider();
    }),
    // 把老用户填在 settings 里的 key 迁到 SecretStorage
    vscode.commands.registerCommand("novelpad.rag.migrateKey", async () => {
      const moved = await migrateKeyToSecret(context.secrets);
      if (!moved) void vscode.window.showInformationMessage("NovelPad：settings 里没有需要迁移的 Key");
      await decision.refresh();
      continuation.decider = decision.provider();
    }),
    vscode.commands.registerCommand("novelpad.rag.rebuild", () => rag.rebuild()),
    vscode.commands.registerCommand("novelpad.rag.status", () => rag.getStatus()),
    vscode.commands.registerCommand("novelpad.rag.search", async () => {
      const q = await vscode.window.showInputBox({ prompt: "在作品里检索（相似场景 / 设定）", placeHolder: "如：残念对过去的态度" });
      if (!q) return;
      const projectRoot = store.project?.root;
      const hits = await rag.search(q, { topK: 8 });
      if (!hits.length) return void vscode.window.showInformationMessage("没有命中（索引是否已建立？）");
      const items = hits.map((h) => {
        const m = h.chunk.meta;
        const where = m.kind === "chapter" ? `第 ${m.order} 章` : m.kind === "entity" ? `设定 · ${m.entity}` : m.kind === "lore" ? `世界观 · ${m.title}` : `大纲 · ${m.title}`;
        const section = (m as { section?: string }).section;
        return {
          label: `${(h.score * 100).toFixed(0)}%  ${where}${section ? " / " + section : ""}`,
          description: h.chunk.text.replace(/\s+/g, " ").slice(0, 80),
          detail: h.chunk.text.slice(0, 300),
          meta: m,
        };
      });
      type Item = (typeof items)[number];
      const pick = (await vscode.window.showQuickPick(items as vscode.QuickPickItem[], { title: `检索：${q}`, matchOnDescription: true, matchOnDetail: true })) as Item | undefined;
      if (pick) {
        const root = store.root;
        if (!root || store.project?.root !== projectRoot) return;
        const uri = vscode.Uri.joinPath(root, ...pick.meta.file.split("/"));
        const entity = store.project?.entities.find(e => e.relativePath === pick.meta.file);
        if (entity) return vscode.commands.executeCommand("novelpad.openEntity", entity);
        const chapter = store.project?.chapters.find(c => c.relativePath === pick.meta.file);
        const doc = await vscode.workspace.openTextDocument(chapter ? bodyUri(chapter.path) : uri);
        const editor = await vscode.window.showTextDocument(doc);
        // 尝试定位 section 标题
        const sec = (pick.meta as { section?: string }).section;
        if (sec) {
          for (let i = 0; i < doc.lineCount; i++) {
            if (doc.lineAt(i).text.includes(sec)) {
              editor.selection = new vscode.Selection(i, 0, i, 0);
              editor.revealRange(new vscode.Range(i, 0, i + 10, 0), vscode.TextEditorRevealType.InCenter);
              break;
            }
          }
        }
      }
    }),
    vscode.commands.registerCommand("novelpad.decision.review", () => decision.reviewActiveChapter()),
    vscode.commands.registerCommand("novelpad.decision.clear", () => decision.clear()),
    vscode.commands.registerCommand("novelpad.decision.resolve", () => decision.resolveSelection()),
    vscode.commands.registerCommand("novelpad.decision.test", async () => {
      const decider = await decision.requestProvider();
      if (!decider) return;
      const local = decision.usesLocalModel;
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "决策模型连接测试" }, async () => {
        try {
          const r = await decider.decide({
            state: "林晚推门进去，听见身后有人落锁。她握住口袋里的折叠刀，没有回头。",
            questions: { tension: { type: "noul", instructions: "这段文字气氛紧张吗？" } },
          });
          const tension = (r.answers.tension as { noul: number }).noul;
          const result = local ? (tension > 0.5 ? "紧张" : tension < 0.5 ? "不紧张" : "不确定") : `P(紧张)=${tension.toFixed(2)}`;
          void vscode.window.showInformationMessage(`决策模型连接成功 · ${r.latencyMs.toFixed(0)}ms · ${result}`);
        } catch (e) {
          void vscode.window.showErrorMessage(`决策模型失败：${(e as Error).message}`);
        }
      });
    }),
  ];
  context.subscriptions.push(...d);

  // 作品变化时只读取现有索引。建立和更新由手动命令触发。
  context.subscriptions.push(store.onDidChange(() => {
    void rag.ensure();
  }));

  return { rag, decision };
}
