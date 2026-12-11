/**
 * RAG 管理：索引构建 / 增量更新 / 检索（含 rerank）
 */
import * as vscode from "vscode";
import {
  DashScopeReranker,
  OpenAICompatibleEmbedding,
  VectorIndex,
  collectChunks,
  hashText,
  type Chunk,
  type ChunkMeta,
  type EmbeddingProvider,
  type IndexResult,
  type SearchHit,
} from "@novelpad/core";
import type { ProjectStore } from "../store";
import { ragEnvReady, readDashScopeEnv } from "../features/dashscope-creds";
import type { LocalModels } from "../local-models/manager";

export const RAG_CFG = {
  enabled: "novelpad.rag.enabled",
  backend: "novelpad.rag.backend",
  model: "novelpad.rag.embeddingModel",
  rerank: "novelpad.rag.rerank",
  rerankModel: "novelpad.rag.rerankModel",
  topK: "novelpad.rag.topK",
} as const;

export interface RagIndexStatus {
  state: "no-project" | "unconfigured" | "needs-download" | "missing" | "building" | "ready";
  chunks: number;
  modelLabel?: string;
}

const DEFAULT_MODEL = "qwen3.7-text-embedding-flash";
type LocalEmbedding = Pick<LocalModels, "embeddingState" | "embeddingProvider" | "chooseAndDownload">;
type IndexSource =
  | ({ kind: "local" } & ReturnType<LocalEmbedding["embeddingState"]>)
  | { kind: "dashscope"; id: string };
type DashScopeCredentials = { apiKey: string; workspaceId: string };
type IndexTarget = { root: string; source: IndexSource; credentials?: DashScopeCredentials };

function splitLocalChunks(chunks: Chunk[], contextSize: number): Chunk[] {
  // 用 UTF-8 字节数保守限制输入，并给特殊标记及查询指令预留空间。
  const maxBytes = Math.max(4, contextSize - 64);
  return chunks.flatMap((chunk) => {
    if (Buffer.byteLength(chunk.text, "utf8") <= maxBytes) return [chunk];

    const parts: Chunk[] = [];
    let text = "";
    let bytes = 0;
    for (const character of chunk.text) {
      const characterBytes = Buffer.byteLength(character, "utf8");
      if (bytes + characterBytes > maxBytes) {
        parts.push({ ...chunk, id: `${chunk.id}/${parts.length}`, text, hash: hashText(text) });
        text = "";
        bytes = 0;
      }
      text += character;
      bytes += characterBytes;
    }
    if (text) parts.push({ ...chunk, id: `${chunk.id}/${parts.length}`, text, hash: hashText(text) });
    return parts;
  });
}

export class RagManager implements vscode.Disposable {
  private loaded: { target: IndexTarget; index: VectorIndex } | undefined;
  private readonly builds = new Map<string, Promise<IndexResult | undefined>>();
  private reranker: DashScopeReranker | undefined;
  /** 建 reranker 时用的凭据，变了就重建（改设置不用重载窗口） */
  private _rerankKey: string | undefined;
  private _rerankWs: string | undefined;
  private _rerankModel: string | undefined;
  private readonly status: vscode.StatusBarItem;

  constructor(
    private readonly store: ProjectStore,
    private readonly secrets: vscode.SecretStorage,
    private readonly local?: LocalEmbedding,
  ) {
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 98);
    this.status.command = "novelpad.rag.rebuild";
  }

  /**
   * DashScope 凭据（每次现读，不缓存值——只缓存由它派生的 provider）。
   *
   * 为什么现读：key 存在 SecretStorage 里，作者刚在另一个窗口改过、
   * 或者用命令重新设过，缓存会让他「改了没反应」。
   * 读一次是本地内存操作，成本可以忽略。
   *
   * workspaceId 只被 Rerank 用到（Embedding 走官方 dashscope 域名）。
   * 所以 key 必须有；workspaceId 可以为空，只是 rerank 会跳过。
   */
  private async dashscope(): Promise<DashScopeCredentials | undefined> {
    const env = await readDashScopeEnv(this.secrets);
    const creds = ragEnvReady(env);
    if (!creds.usable) return undefined;
    return { apiKey: creds.apiKey, workspaceId: creds.workspaceId };
  }

  /** 供状态栏 / 命令判断是否已配置（异步，因为 key 在 SecretStorage） */
  async hasApiKeyAsync(): Promise<boolean> {
    return !!(await this.dashscope());
  }

  /** Rerank 需要 workspaceId；没有就静默降级（不报错，只是排序差一点） */
  async hasRerankAsync(): Promise<boolean> {
    const creds = ragEnvReady(await readDashScopeEnv(this.secrets));
    return creds.canRerank;
  }

  get size(): number {
    const loaded = this.loaded;
    return loaded && this.isCurrent(loaded.target) ? loaded.index.size : 0;
  }

  get isIndexed(): boolean {
    return this.size > 0;
  }

  private source(): IndexSource {
    const settings = vscode.workspace.getConfiguration();
    if (this.local && settings.get<"local" | "dashscope">(RAG_CFG.backend, "local") !== "dashscope") {
      return { kind: "local", ...this.local.embeddingState() };
    }
    return { kind: "dashscope", id: settings.get(RAG_CFG.model, DEFAULT_MODEL) };
  }

  private isCurrent({ root, source }: IndexTarget): boolean {
    if (this.store.project?.root !== root) return false;
    const current = this.source();
    if (current.kind !== source.kind || current.id !== source.id) return false;
    return source.kind === "dashscope" ||
      (current.kind === "local" && current.installed === source.installed && current.contextSize === source.contextSize);
  }

  private async resolveTarget(root: string): Promise<IndexTarget> {
    const source = this.source();
    const credentials = source.kind === "dashscope" ? await this.dashscope() : undefined;
    return { root, source, credentials };
  }

  private indexFile({ root, source }: IndexTarget): string {
    const name = source.kind === "local" ? `vectors-local-${hashText(source.id)}.json` : "vectors.json";
    return vscode.Uri.joinPath(vscode.Uri.file(root), ".novelpad", "index", name).fsPath;
  }

  private embedder({ source, credentials }: IndexTarget): EmbeddingProvider | undefined {
    if (source.kind === "local") return source.installed ? this.local?.embeddingProvider() : undefined;
    if (!credentials) return undefined;
    return new OpenAICompatibleEmbedding({
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      apiKey: credentials.apiKey,
      model: source.id,
    });
  }

  private async inspect(): Promise<{ target: IndexTarget; index?: VectorIndex } | undefined> {
    const root = this.store.project?.root;
    if (!root) {
      this.loaded = undefined;
      return undefined;
    }
    const target = await this.resolveTarget(root);
    if (!this.isCurrent(target)) return undefined;

    const loaded = this.loaded;
    if (loaded && this.isCurrent(loaded.target) && loaded.target.credentials?.apiKey === target.credentials?.apiKey) {
      return { target, index: loaded.index };
    }

    const embedder = this.embedder(target);
    const index = embedder ? VectorIndex.load(this.indexFile(target), embedder) : undefined;
    this.loaded = index ? { target, index } : undefined;
    return { target, index };
  }

  /** 读现有索引与凭据配置，供书房展示。 */
  async getStatus(): Promise<RagIndexStatus> {
    const inspected = await this.inspect();
    if (!inspected || !this.isCurrent(inspected.target)) return { state: "no-project", chunks: 0 };
    const { target: { root, source, credentials }, index } = inspected;
    const model = source.kind === "local" ? { modelLabel: source.label } : {};
    if (source.kind === "local" && !source.installed) return { state: "needs-download", chunks: 0, ...model };
    if (source.kind === "dashscope" && !credentials) return { state: "unconfigured", chunks: 0 };
    const chunks = index?.size ?? 0;
    if (this.builds.has(root)) return { state: "building", chunks, ...model };
    return { state: index ? "ready" : "missing", chunks, ...model };
  }

  /** 惰性加载索引（文件存在且模型一致） */
  async ensure(): Promise<VectorIndex | undefined> {
    const inspected = await this.inspect();
    this.updateStatus();
    return inspected && this.isCurrent(inspected.target) ? inspected.index : undefined;
  }

  /** 同一作品的重复触发等待同一次构建。 */
  rebuild(opts: { silent?: boolean } = {}): Promise<IndexResult | undefined> {
    const project = this.store.project;
    if (!project) {
      if (!opts.silent) void vscode.window.showWarningMessage("NovelPad：请先打开一部作品");
      return Promise.resolve(undefined);
    }
    const existing = this.builds.get(project.root);
    if (existing) return existing;
    const pending = this.buildIndex(project, opts.silent).finally(() => {
      this.builds.delete(project.root);
      this.updateStatus();
    });
    this.builds.set(project.root, pending);
    return pending;
  }

  private async buildIndex(project: NonNullable<ProjectStore["project"]>, silent?: boolean): Promise<IndexResult | undefined> {
    let cancelled = false;
    try {
      let target = await this.resolveTarget(project.root);
      if (!this.isCurrent(target)) return undefined;
      let embedder = this.embedder(target);
      if (!embedder) {
        if (!silent && target.source.kind === "local") {
          const selected = await this.local?.chooseAndDownload("embedding");
          if (!selected || this.store.project?.root !== project.root) return undefined;
          target = await this.resolveTarget(project.root);
          if (target.source.kind !== "local" || !this.isCurrent(target)) return undefined;
          embedder = this.embedder(target);
        } else if (!silent) {
          const action = await vscode.window.showWarningMessage("NovelPad：RAG 需要百炼（DashScope）API Key", "设置 Key");
          if (action) await vscode.commands.executeCommand("novelpad.rag.setApiKey");
        }
        if (!embedder) return undefined;
      }
      const { source, credentials } = target;
      if (source.kind === "dashscope" && !credentials?.workspaceId) {
        void vscode.window.setStatusBarMessage("NovelPad：未填业务空间 ID，Rerank 已跳过（向量检索仍可用）", 6000);
      }
      const file = this.indexFile(target);
      const idx = VectorIndex.load(file, embedder) ?? new VectorIndex(embedder);
      const collected = collectChunks(this.store.project?.root === project.root ? this.store.project : project);
      const chunks = source.kind === "local" ? splitLocalChunks(collected, source.contextSize) : collected;
      this.status.text = `$(sync~spin) 索引中 0/${chunks.length}`;
      this.status.show();
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "NovelPad 建立向量索引", cancellable: true },
        async (progress, token) => {
          const controller = new AbortController();
          const cancel = () => {
            cancelled = true;
            controller.abort();
          };
          const subscription = token.onCancellationRequested(cancel);
          if (token.isCancellationRequested) cancel();
          let previousPercent = 0;
          try {
            return await idx.sync(chunks, (done, total) => {
              const percent = total ? Math.floor(done / total * 100) : 100;
              progress.report({ message: `${done}/${total}`, increment: percent - previousPercent });
              previousPercent = percent;
              if (this.store.project?.root === project.root) {
                this.status.text = `$(sync~spin) 索引中 ${done}/${total}`;
              }
            }, controller.signal);
          } finally {
            subscription.dispose();
          }
        },
      );
      idx.save(file);
      if (this.isCurrent(target)) {
        this.loaded = { target, index: idx };
      }
      if (!silent) {
        void vscode.window.showInformationMessage(
          `NovelPad：索引完成 — ${result.chunks} 块（新增 ${result.added}，未变 ${result.unchanged}${result.removed ? `，移除 ${result.removed}` : ""}），${result.tokens.toLocaleString()} tokens`,
        );
      }
      return result;
    } catch (e) {
      if (cancelled) {
        if (!silent) void vscode.window.showInformationMessage("已取消建立索引，原有索引保持不变");
        return undefined;
      }
      void vscode.window.showErrorMessage(`NovelPad 索引失败：${(e as Error).message}`);
      return undefined;
    }
  }

  /** 检索（可选 rerank） */
  async search(query: string, opts: { topK?: number; filter?: (m: ChunkMeta) => boolean; rerank?: boolean } = {}): Promise<SearchHit[]> {
    const inspected = await this.inspect();
    this.updateStatus();
    if (!inspected?.index?.size || !this.isCurrent(inspected.target)) return [];
    const { index: idx, target } = inspected;
    const c = vscode.workspace.getConfiguration();
    const topK = opts.topK ?? c.get<number>(RAG_CFG.topK, 5);
    const useRerank = opts.rerank ?? c.get<boolean>(RAG_CFG.rerank, true);

    let reranker: DashScopeReranker | undefined;
    if (useRerank && target.source.kind === "dashscope") {
      const ds = target.credentials;
      // 没有 workspaceId 就跳过 rerank：之前会拼出
      // https://.cn-beijing.maas... 这种 URL，请求必然失败，
      // 然后 catch 里静默退回纯向量——作者永远不知道自己少了配置。
      if (ds?.workspaceId) {
        const model = c.get<string>(RAG_CFG.rerankModel, "qwen3.7-text-rerank");
        // 缓存失效：改 key / workspace / model 都要重建，否则要重载窗口
        if (this.reranker && (this._rerankKey !== ds.apiKey || this._rerankWs !== ds.workspaceId || this._rerankModel !== model)) {
          this.reranker = undefined;
        }
        this.reranker ??= new DashScopeReranker({ workspaceId: ds.workspaceId, apiKey: ds.apiKey, model });
        this._rerankKey = ds.apiKey;
        this._rerankWs = ds.workspaceId;
        this._rerankModel = model;
        reranker = this.reranker;
      }
    }
    let hits: SearchHit[];
    try {
      hits = await idx.search(query, { topK, filter: opts.filter, reranker, recallK: Math.max(topK * 3, 12) });
    } catch (e) {
      // rerank 失败退回纯向量
      if (!reranker) throw e;
      if (!this.isCurrent(target)) return [];
      hits = await idx.search(query, { topK, filter: opts.filter });
    }
    return this.isCurrent(target) ? hits : [];
  }

  /** 把检索结果格式化为可注入 prompt 的文本 */
  static formatHits(hits: SearchHit[], maxChars = 2400): string {
    let out = "";
    for (const h of hits) {
      const m = h.chunk.meta;
      const where =
        m.kind === "chapter" ? `第 ${m.order} 章「${m.title}」`
        : m.kind === "entity" ? `设定「${m.entity}」${m.section ? ` / ${m.section}` : ""}`
        : m.kind === "lore" ? `世界观「${m.title}」${m.section ? ` / ${m.section}` : ""}`
        : `大纲「${m.title}」`;
      const piece = `【${where}】\n${h.chunk.text.trim()}\n\n`;
      if (out.length + piece.length > maxChars) break;
      out += piece;
    }
    return out;
  }

  private updateStatus(): void {
    const root = this.store.project?.root;
    if (root && this.builds.has(root)) {
      this.status.text = "$(sync~spin) 索引中";
      this.status.show();
      return;
    }
    const chunks = this.size;
    if (chunks) {
      this.status.text = `$(database) 索引 ${chunks}`;
      this.status.tooltip = "NovelPad 向量索引（点击重建）";
      this.status.show();
    } else this.status.hide();
  }

  dispose(): void {
    this.status.dispose();
  }
}
