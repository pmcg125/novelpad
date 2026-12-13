import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import * as vscode from "vscode";
import { LocalDecisionProvider, OpenAICompatibleEmbedding, type Decider, type EmbeddingProvider } from "@novelpad/core";
import { DECISION_MODELS, EMBEDDING_MODELS, type LocalModel, type ModelKind } from "./catalog";
import { downloadModel, hasModelFile } from "./download";
import { LocalModelRuntime } from "./runtime";

const SETTINGS = "novelpad.localModels";
const KIND_LABELS = { embedding: "向量检索", decision: "章节审查与冲突裁决" } as const;

export class LocalModels implements vscode.Disposable {
  private readonly runtime = new LocalModelRuntime();
  private readonly changed = new vscode.EventEmitter<void>();
  private readonly lifetime = new AbortController();
  private readonly selections = new Map<ModelKind, Promise<boolean>>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly context: vscode.ExtensionContext) {}

  private current<T extends LocalModel>(models: readonly T[]): T {
    const saved = this.context.globalState.get<string>(`${SETTINGS}.${models[0]!.kind}`);
    return models.find((model) => model.id === saved) ?? models[0]!;
  }

  private file(model: LocalModel): string {
    return join(this.context.globalStorageUri.fsPath, "models", `${model.id}-${model.sha256.slice(0, 12)}.gguf`);
  }

  private installed(model: LocalModel): boolean {
    return hasModelFile(this.file(model), model.bytes);
  }

  embeddingState(): { id: string; label: string; installed: boolean; contextSize: number } {
    const model = this.current(EMBEDDING_MODELS);
    return { id: model.id, label: model.label, installed: this.installed(model), contextSize: model.contextSize };
  }

  embeddingProvider(): EmbeddingProvider {
    const model = this.current(EMBEDDING_MODELS);
    const embed = async (texts: string[], signal?: AbortSignal) => {
      if (!texts.length) return { vectors: [], model: model.id, promptTokens: 0 };
      signal?.throwIfAborted();
      const endpoint = await this.endpoint(model);
      signal?.throwIfAborted();
      const provider = new OpenAICompatibleEmbedding({ ...endpoint, model: model.id, batchSize: 1, timeoutMs: 120_000 });
      const result = await provider.embed(texts, signal);
      if (result.vectors.some((vector) => vector.length !== model.dimensions || !vector.every(Number.isFinite))) {
        throw new Error(`${model.label} 返回了无效向量`);
      }
      return result;
    };
    return { id: model.id, dims: model.dimensions, embed, embedQuery: (text) => embed([model.queryPrefix + text]) };
  }

  decisionProvider(): Decider | undefined {
    const model = this.current(DECISION_MODELS);
    if (!this.installed(model)) return undefined;
    return {
      decide: async (request) => {
        const endpoint = await this.endpoint(model);
        return new LocalDecisionProvider({ ...endpoint, model: model.id }).decide(request);
      },
    };
  }

  private endpoint(model: LocalModel) {
    if (!this.installed(model)) throw new Error(`请先下载 ${model.label}`);
    return this.runtime.endpoint({
      executable: this.runtimePath(),
      kind: model.kind,
      modelPath: this.file(model),
      contextSize: model.contextSize,
      ...(model.kind === "embedding" ? { pooling: model.pooling } : {}),
    });
  }

  private runtimePath(): string {
    // 可执行文件路径只接受应用级用户设置，避免作品设置指定可执行程序。
    const setting = vscode.workspace.getConfiguration(SETTINGS).inspect<string>("runtimePath")?.globalValue;
    const bundled = join(vscode.env.appRoot, "novelpad-runtime", "llama-server.exe");
    const path = setting || bundled;
    if (isAbsolute(path)) {
      try {
        if (statSync(path).isFile()) return path;
      } catch {
        // 下面统一给出配置入口。
      }
    }
    throw new Error("找不到本地推理引擎。请使用 NovelPad Windows x64 安装包，或在用户设置中指定 llama-server 路径");
  }

  async manage(): Promise<void> {
    const embedding = this.current(EMBEDDING_MODELS);
    const decision = this.current(DECISION_MODELS);
    const items = [embedding, decision].map((model) => ({
      modelKind: model.kind,
      label: model.kind === "embedding" ? "向量模型" : "决策模型",
      description: model.label,
      detail: this.installed(model) ? "已安装" : "待下载",
    }));
    const selected = await vscode.window.showQuickPick(items, { title: "NovelPad 本地模型" });
    if (selected) await this.chooseAndDownload(selected.modelKind);
  }

  chooseAndDownload(kind: ModelKind): Promise<boolean> {
    const active = this.selections.get(kind);
    if (active) return active;
    const selection = this.select(kind).finally(() => this.selections.delete(kind));
    this.selections.set(kind, selection);
    return selection;
  }

  private async select(kind: ModelKind): Promise<boolean> {
    const models: readonly LocalModel[] = kind === "embedding" ? EMBEDDING_MODELS : DECISION_MODELS;
    const current = this.current(models);
    const items = models.map((model) => {
      const installed = this.installed(model);
      return {
        model,
        label: model.label,
        description: [model.recommended ? "推荐" : undefined, current.id === model.id ? "当前" : undefined, "Q4_K_M"].filter(Boolean).join(" · "),
        detail: installed ? "已安装 · 选择后启用" : `下载约 ${(model.bytes / 1_000_000).toFixed(0)} MB · ${model.sources.map((source) => source.label).join(" → ")}`,
      };
    });
    const selected = await vscode.window.showQuickPick(items, {
      title: `本地${KIND_LABELS[kind]}模型`,
      placeHolder: "选择一项启用，首次使用时下载到本机",
    });
    if (!selected || this.lifetime.signal.aborted) return false;
    const { model } = selected;

    try {
      this.runtimePath();
      if (!this.installed(model) && !await this.download(model)) return false;
      await this.context.globalState.update(`${SETTINGS}.${kind}`, model.id);
      this.changed.fire();
      void vscode.window.showInformationMessage(`已启用 ${model.label}（${KIND_LABELS[kind]}）`);
      return true;
    } catch (error) {
      const action = await vscode.window.showErrorMessage(`${model.label} 启用失败：${(error as Error).message}`, "打开本地模型设置");
      if (action) void vscode.commands.executeCommand("workbench.action.openSettings", `${SETTINGS}.runtimePath`);
      return false;
    }
  }

  private download(model: LocalModel): Thenable<boolean> {
    return vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: `下载 ${model.label}（Q4_K_M）`,
      cancellable: true,
    }, async (progress, token) => {
      const request = new AbortController();
      const cancel = () => request.abort();
      const subscription = token.onCancellationRequested(cancel);
      this.lifetime.signal.addEventListener("abort", cancel, { once: true });
      if (token.isCancellationRequested || this.lifetime.signal.aborted) cancel();
      let highestPercent = 0;
      let latestUpdate = -Infinity;
      try {
        await downloadModel(model, this.file(model), request.signal, (source, received) => {
          const now = Date.now();
          if (received && received !== model.bytes && now - latestUpdate < 400) return;
          const percent = Math.floor(received / model.bytes * 100);
          const increment = Math.max(0, percent - highestPercent);
          highestPercent += increment;
          latestUpdate = now;
          progress.report({ message: `${source} · ${percent}%`, increment });
        });
        return true;
      } catch (error) {
        if (request.signal.aborted) {
          if (!this.lifetime.signal.aborted) void vscode.window.showInformationMessage("已取消下载，当前模型和作品索引保持不变。");
          return false;
        }
        throw error;
      } finally {
        this.lifetime.signal.removeEventListener("abort", cancel);
        subscription.dispose();
      }
    });
  }

  dispose(): void {
    this.lifetime.abort();
    this.runtime.dispose();
    this.changed.dispose();
  }
}
