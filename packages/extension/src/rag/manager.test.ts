import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashText, loadProject, type EmbeddingResult } from "@novelpad/core";
import type { SecretStorage } from "vscode";
import type { ProjectStore } from "../store";
import { RagManager } from "./manager";

const mocks = vi.hoisted(() => ({
  embed: vi.fn<(texts: string[]) => Promise<EmbeddingResult>>(),
  config: new Map<string, string>(),
  executeCommand: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
}));

vi.mock("vscode", async () => {
  const { join } = await import("node:path");
  return {
    Uri: {
      file: (fsPath: string) => ({ fsPath }),
      joinPath: (uri: { fsPath: string }, ...parts: string[]) => ({ fsPath: join(uri.fsPath, ...parts) }),
    },
    StatusBarAlignment: { Left: 1 },
    ProgressLocation: { Notification: 15 },
    commands: { executeCommand: mocks.executeCommand },
    workspace: {
      getConfiguration: () => ({ get: (key: string, fallback: string) => mocks.config.get(key) ?? fallback }),
    },
    window: {
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      showWarningMessage: mocks.showWarningMessage,
      showErrorMessage: mocks.showErrorMessage,
      showInformationMessage: () => Promise.resolve(undefined),
      setStatusBarMessage: () => ({ dispose() {} }),
      withProgress: (_options: unknown, task: (progress: { report(): void }) => Promise<unknown>) => task({ report() {} }),
    },
  };
});

vi.mock("@novelpad/core", async (load) => {
  const original = await load<typeof import("@novelpad/core")>();
  return {
    ...original,
    OpenAICompatibleEmbedding: class {
      readonly id: string;
      readonly dims = 2;
      constructor(config: { model: string }) {
        this.id = `test:${config.model}`;
      }
      embed = mocks.embed;
    },
  };
});

describe("作品向量索引的手动构建", () => {
  const tempDir = fs.realpathSync(os.tmpdir());
  let temp: string;
  let apiKey: string | undefined;
  let store: { project: ProjectStore["project"] };
  let secrets: SecretStorage;
  let rag: RagManager;
  const vectorResult = (texts: string[]): EmbeddingResult => ({
    model: "test",
    vectors: texts.map(() => [1, 0]),
    promptTokens: texts.length,
  });

  function project(name: string): NonNullable<ProjectStore["project"]> {
    const root = path.join(temp, name);
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, "设定.md"), name, "utf8");
    return loadProject({ root });
  }

  function useLocalModel(overrides: { installed?: boolean; contextSize?: number } = {}) {
    const state = { id: "qwen-embedding-q4km", label: "Qwen Q4_K_M", installed: true, contextSize: 2048, ...overrides };
    const embed = vi.fn(async (texts: string[]) => vectorResult(texts));
    const chooseAndDownload = vi.fn(async (_kind: "embedding" | "decision") => { state.installed = true; });
    rag.dispose();
    rag = new RagManager(store as ProjectStore, secrets, {
      embeddingState: () => ({ ...state }),
      embeddingProvider: () => ({ id: state.id, dims: 2, embed }),
      chooseAndDownload,
    });
    return { state, embed, chooseAndDownload };
  }

  beforeEach(() => {
    temp = fs.mkdtempSync(path.join(tempDir, "novelpad-rag-"));
    apiKey = undefined;
    store = { project: undefined };
    secrets = {
      get: vi.fn(async () => apiKey),
      keys: async () => [],
      store: async (_key, value) => { apiKey = value; },
      delete: async () => { apiKey = undefined; },
      onDidChange: () => ({ dispose() {} }),
    };
    rag = new RagManager(store as ProjectStore, secrets);
    mocks.config.clear();
    mocks.embed.mockReset().mockImplementation(async (texts) => vectorResult(texts));
    mocks.executeCommand.mockReset();
    mocks.showWarningMessage.mockReset().mockResolvedValue(undefined);
    mocks.showErrorMessage.mockReset();
  });

  afterEach(() => {
    rag.dispose();
    expect(path.dirname(fs.realpathSync(temp))).toBe(tempDir);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it("只读状态时不请求向量服务，手动构建后才产生索引", async () => {
    expect(await rag.getStatus()).toEqual({ state: "no-project", chunks: 0 });
    store.project = project("新书");
    expect(await rag.getStatus()).toEqual({ state: "unconfigured", chunks: 0 });
    apiKey = "fake-key";
    expect(await rag.ensure()).toBeUndefined();
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });
    expect(mocks.embed).not.toHaveBeenCalled();

    expect(await rag.rebuild()).toMatchObject({ added: 1, chunks: 1 });
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1 });
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(await rag.rebuild()).toMatchObject({ unchanged: 1, chunks: 1 });
    expect(mocks.embed).toHaveBeenCalledTimes(1);
  });

  it("缺 Key 时给出设置入口，取消时保持未配置", async () => {
    store.project = project("待设置");
    await rag.rebuild();
    expect(mocks.executeCommand).not.toHaveBeenCalled();
    expect(await rag.getStatus()).toEqual({ state: "unconfigured", chunks: 0 });

    mocks.showWarningMessage.mockResolvedValue("设置 Key");
    await rag.rebuild();
    expect(mocks.executeCommand).toHaveBeenCalledWith("novelpad.rag.setApiKey");
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("快速重复触发复用同一个任务，构建状态结束后更新", async () => {
    store.project = project("并发点击");
    apiKey = "fake-key";
    let finish!: (result: EmbeddingResult) => void;
    mocks.embed.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = rag.rebuild();
    expect(rag.rebuild()).toBe(pending);
    expect(await rag.getStatus()).toEqual({ state: "building", chunks: 0 });

    finish(vectorResult(["块"]));
    expect(await pending).toMatchObject({ chunks: 1 });
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1 });
  });

  it("切换作品与模型时不会读到旧索引", async () => {
    const first = project("甲");
    const second = project("乙");
    apiKey = "fake-key";
    store.project = first;
    await rag.rebuild();
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1 });

    store.project = second;
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });
    expect(await rag.search("甲书里的事")).toEqual([]);
    expect(mocks.embed).toHaveBeenCalledTimes(1);

    store.project = first;
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1 });
    mocks.config.set("novelpad.rag.embeddingModel", "new-model");
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });
  });

  it("切换作品后，之前发起的任务只完成原作品索引", async () => {
    const first = project("甲");
    const second = project("乙");
    apiKey = "fake-key";
    store.project = first;
    let start!: () => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    let finish!: (result: EmbeddingResult) => void;
    mocks.embed.mockImplementationOnce(() => {
      start();
      return new Promise((resolve) => { finish = resolve; });
    });
    const pending = rag.rebuild();
    await started;
    store.project = second;
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });
    finish(vectorResult(["甲"]));
    expect(await pending).toMatchObject({ chunks: 1 });
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });

    store.project = first;
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1 });
  });

  it("默认本地模型未安装时只报告状态，手动点击才选择下载，下载完成后仍等待建立索引", async () => {
    const { embed, chooseAndDownload } = useLocalModel({ installed: false });
    apiKey = "fake-key";
    store.project = project("本地待下载");
    expect(await rag.getStatus()).toEqual({ state: "needs-download", chunks: 0, modelLabel: "Qwen Q4_K_M" });
    expect(await rag.search("查询")).toEqual([]);
    await rag.rebuild({ silent: true });
    expect(chooseAndDownload).not.toHaveBeenCalled();

    await rag.rebuild();
    expect(chooseAndDownload.mock.calls).toEqual([["embedding"]]);
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0, modelLabel: "Qwen Q4_K_M" });
    expect(embed).not.toHaveBeenCalled();

    expect(await rag.rebuild()).toMatchObject({ added: 1, chunks: 1 });
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1, modelLabel: "Qwen Q4_K_M" });
    expect(await rag.search("查询", { rerank: true })).toHaveLength(1);
    expect(embed).toHaveBeenCalledTimes(2);
    expect(secrets.get).not.toHaveBeenCalled();
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("本地索引按作品和模型隔离，云端仍使用旧索引路径", async () => {
    const { state, embed } = useLocalModel();
    const first = project("本地甲");
    store.project = first;
    await rag.rebuild();
    const qwenId = state.id;
    const indexDir = path.join(first.root, ".novelpad", "index");
    const qwenFile = `vectors-local-${hashText(qwenId)}.json`;
    expect(fs.readdirSync(indexDir)).toEqual([qwenFile]);

    store.project = project("本地乙");
    expect(await rag.search("查询")).toEqual([]);
    store.project = first;
    state.id = "bge-embedding-q4km";
    state.label = "BGE Q4_K_M";
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0, modelLabel: "BGE Q4_K_M" });
    expect(await rag.search("查询")).toEqual([]);
    expect(embed).toHaveBeenCalledTimes(1);
    await rag.rebuild();
    expect(fs.readdirSync(indexDir).sort()).toEqual([qwenFile, `vectors-local-${hashText(state.id)}.json`].sort());

    apiKey = "fake-key";
    mocks.config.set("novelpad.rag.backend", "dashscope");
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0 });
    await rag.rebuild();
    expect(fs.existsSync(path.join(indexDir, "vectors.json"))).toBe(true);
    expect(mocks.embed).toHaveBeenCalledTimes(1);

    mocks.config.delete("novelpad.rag.backend");
    state.id = qwenId;
    state.label = "Qwen Q4_K_M";
    expect(await rag.getStatus()).toEqual({ state: "ready", chunks: 1, modelLabel: "Qwen Q4_K_M" });
    expect(await rag.rebuild()).toMatchObject({ added: 0, unchanged: 1 });
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("切换本地模型后，在途构建只写回原模型的索引", async () => {
    const { state, embed } = useLocalModel();
    const originalId = state.id;
    store.project = project("切换模型");
    let start!: () => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    let finish!: (result: EmbeddingResult) => void;
    embed.mockImplementationOnce(() => {
      start();
      return new Promise((resolve) => { finish = resolve; });
    });

    const pending = rag.rebuild();
    await started;
    state.id = "bge-embedding-q4km";
    state.label = "BGE Q4_K_M";
    finish(vectorResult(["切换模型"]));
    expect(await pending).toMatchObject({ added: 1, chunks: 1 });
    expect(rag.size).toBe(0);
    expect(await rag.getStatus()).toEqual({ state: "missing", chunks: 0, modelLabel: "BGE Q4_K_M" });
    expect(fs.readdirSync(path.join(store.project.root, ".novelpad", "index"))).toEqual([
      `vectors-local-${hashText(originalId)}.json`,
    ]);
  });

  it("小上下文模型建立索引时保留超长中文和补充平面字符", async () => {
    const { embed } = useLocalModel({ contextSize: 512 });
    store.project = project("长段落");
    const body = "人物🌱关系".repeat(300);
    fs.writeFileSync(path.join(store.project.root, "设定.md"), body, "utf8");

    const result = await rag.rebuild();
    const texts = embed.mock.calls.flatMap(([input]) => input);
    expect(result?.chunks).toBeGreaterThan(1);
    expect(texts.join("")).toBe(body);
    expect(texts.every((input) => Buffer.byteLength(input, "utf8") <= 512 - 64)).toBe(true);
    expect(texts.every((input) => !/[\uD800-\uDFFF]/u.test(input))).toBe(true);
    expect(await rag.rebuild()).toMatchObject({ added: 0, unchanged: texts.length });
  });
});
