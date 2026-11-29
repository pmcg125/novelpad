/**
 * RAG 管理：索引构建 / 增量更新 / 检索（含 rerank）
 */
import * as vscode from "vscode";
import {
  DashScopeReranker,
  OpenAICompatibleEmbedding,
  VectorIndex,
  collectChunks,
  type ChunkMeta,
  type SearchHit,
} from "@novelpad/core";
import type { ProjectStore } from "../store";
import { ragEnvReady, readDashScopeEnv } from "../features/dashscope-creds";

export const RAG_CFG = {
  enabled: "novelpad.rag.enabled",
  model: "novelpad.rag.embeddingModel",
  rerank: "novelpad.rag.rerank",
  rerankModel: "novelpad.rag.rerankModel",
  topK: "novelpad.rag.topK",
} as const;

export class RagManager implements vscode.Disposable {
  private index: VectorIndex | undefined;
  private embedding: OpenAICompatibleEmbedding | undefined;
  private reranker: DashScopeReranker | undefined;
  /** 建 reranker 时用的凭据，变了就重建（改设置不用重载窗口） */
  private _rerankKey: string | undefined;
  private _rerankWs: string | undefined;
  private _rerankModel: string | undefined;
  /** 建 embedding 时用的凭据，变了就重建 */
  private _embedKey: string | undefined;
  private _embedModel: string | undefined;
  private building = false;
  private readonly status: vscode.StatusBarItem;

  constructor(private readonly store: ProjectStore, private readonly secrets: vscode.SecretStorage) {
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
  private async dashscope(): Promise<{ apiKey: string; workspaceId: string } | undefined> {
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
    return this.index?.size ?? 0;
  }

  get isIndexed(): boolean {
    return !!this.index && this.index.size > 0;
  }

  /** 惰性加载索引（文件存在且模型一致） */
  async ensure(): Promise<VectorIndex | undefined> {
    const root = this.store.root;
    const ds = await this.dashscope();
    if (!root || !ds?.apiKey) return undefined;
    const c = vscode.workspace.getConfiguration();
    const model = c.get<string>(RAG_CFG.model, "qwen3.7-text-embedding-flash");

    // 缓存失效：换了 key 或模型就要重建，否则检索用的还是旧凭据
    // （作者改完 Key 发现检索还是 401，只会以为设置没保存）
    if (this.index && (this._embedKey !== ds.apiKey || this._embedModel !== model)) {
      this.index = undefined;
      this.embedding = undefined;
    }
    if (this.index) return this.index;

    this.embedding = new OpenAICompatibleEmbedding({ baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", apiKey: ds.apiKey, model });
    this._embedKey = ds.apiKey;
    this._embedModel = model;
    const file = vscode.Uri.joinPath(root, ".novelpad", "index", "vectors.json").fsPath;
    this.index = VectorIndex.load(file, this.embedding);
    this.updateStatus();
    return this.index;
  }

  /** 构建或增量更新索引 */
  async rebuild(opts: { silent?: boolean } = {}): Promise<{ added: number; unchanged: number; removed: number; tokens: number; chunks: number } | undefined> {
    if (this.building) return undefined;
    const project = this.store.project;
    const ds = await this.dashscope();
    if (!project) {
      if (!opts.silent) void vscode.window.showWarningMessage("NovelPad：请先打开一部作品");
      return undefined;
    }
    if (!ds?.apiKey) {
      if (!opts.silent) {
        void vscode.window.showWarningMessage("NovelPad：RAG 需要百炼（DashScope）API Key", "设置 Key").then((r) => {
          if (r) void vscode.commands.executeCommand("novelpad.rag.setApiKey");
        });
      }
      return undefined;
    }
    const c = vscode.workspace.getConfiguration();
    if (!ds.workspaceId) {
      // 不阻断建索引：Embedding 走官方域名，不需要 workspaceId。
      // 但要说清楚 rerank 不会生效，否则作者会以为「配好了」。
      void vscode.window.setStatusBarMessage("NovelPad：未填业务空间 ID，Rerank 已跳过（向量检索仍可用）", 6000);
    }
    const model = c.get<string>(RAG_CFG.model, "qwen3.7-text-embedding-flash");
    const embedder = new OpenAICompatibleEmbedding({ baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", apiKey: ds.apiKey, model });
    const file = vscode.Uri.joinPath(vscode.Uri.file(project.root), ".novelpad", "index", "vectors.json").fsPath;
    const idx = VectorIndex.load(file, embedder) ?? new VectorIndex(embedder);
    const chunks = collectChunks(project);

    this.building = true;
    this.status.text = "$(sync~spin) 索引中 0/" + chunks.length;
    this.status.show();
    try {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "NovelPad 建立向量索引", cancellable: false },
        async (progress) => {
          return idx.sync(chunks, (done, total) => {
            const inc = Math.max(1, Math.round(total / 20));
            progress.report({ message: `${done}/${total}`, increment: inc });
            this.status.text = `$(sync~spin) 索引中 ${done}/${total}`;
          });
        },
      );
      idx.save(file);
      this.index = idx;
      this.embedding = embedder;
      this.updateStatus();
      if (!opts.silent) {
        void vscode.window.showInformationMessage(
          `NovelPad：索引完成 — ${result.chunks} 块（新增 ${result.added}，未变 ${result.unchanged}${result.removed ? `，移除 ${result.removed}` : ""}），${result.tokens.toLocaleString()} tokens`,
        );
      }
      return result;
    } catch (e) {
      void vscode.window.showErrorMessage(`NovelPad 索引失败：${(e as Error).message}`);
      return undefined;
    } finally {
      this.building = false;
      if (!this.isIndexed) this.status.hide();
    }
  }

  /** 检索（可选 rerank） */
  async search(query: string, opts: { topK?: number; filter?: (m: ChunkMeta) => boolean; rerank?: boolean } = {}): Promise<SearchHit[]> {
    const idx = await this.ensure();
    if (!idx || !idx.size) return [];
    const c = vscode.workspace.getConfiguration();
    const topK = opts.topK ?? c.get<number>(RAG_CFG.topK, 5);
    const useRerank = opts.rerank ?? c.get<boolean>(RAG_CFG.rerank, true);

    let reranker: DashScopeReranker | undefined;
    if (useRerank) {
      const ds = await this.dashscope();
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
    try {
      return await idx.search(query, { topK, filter: opts.filter, reranker, recallK: Math.max(topK * 3, 12) });
    } catch (e) {
      // rerank 失败退回纯向量
      if (reranker) return idx.search(query, { topK, filter: opts.filter });
      throw e;
    }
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
    if (!this.index) return;
    if (this.index.size) {
      this.status.text = `$(database) 索引 ${this.index.size}`;
      this.status.tooltip = "NovelPad 向量索引（点击重建）";
      this.status.show();
    } else this.status.hide();
  }

  dispose(): void {
    this.status.dispose();
  }
}
