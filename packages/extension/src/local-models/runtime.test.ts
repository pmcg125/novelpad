import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalModelRuntime } from "./runtime";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly kill = vi.fn((_signal: string) => true);
  readonly apiKey: string;
  private server?: Server;
  private closed = false;

  constructor(options: SpawnOptions) {
    super();
    this.apiKey = options.env?.LLAMA_API_KEY ?? "";
  }

  async listen(authenticated = true): Promise<string> {
    const server = createServer((request, response) => {
      const allowed = !authenticated || request.headers.authorization === `Bearer ${this.apiKey}`;
      response.writeHead(request.url === "/props" ? allowed ? 200 : 401 : 404).end();
    });
    this.server = server;
    await new Promise<void>((complete, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", complete);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const base = `http://127.0.0.1:${address.port}`;
    this.stderr.write("main: listeni");
    this.stderr.write(`ng on ${base}\r\n`);
    return `${base}/v1`;
  }

  async exit(code = 0): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const server = this.server;
    if (server) await new Promise<void>((complete) => server.close(() => complete()));
    this.stdout.end();
    this.stderr.end();
    this.emit("close", code, null);
  }
}

describe("LocalModelRuntime", () => {
  const options = {
    executable: join(tmpdir(), "NovelPad 测试", "llama-server.exe"),
    kind: "embedding" as const,
    modelPath: join(tmpdir(), "模型 GGUF", "Qwen Q4_K_M.gguf"),
  };
  const workers: FakeChild[] = [];
  let runtime: LocalModelRuntime;

  beforeEach(() => {
    runtime = new LocalModelRuntime();
    workers.length = 0;
    vi.mocked(spawn).mockReset().mockImplementation((_command, _args, spawnOptions) => {
      const worker = new FakeChild(spawnOptions ?? {});
      workers.push(worker);
      return worker as unknown as ChildProcess;
    });
  });

  afterEach(async () => {
    runtime.dispose();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await Promise.all(workers.map((worker) => worker.exit()));
  });

  it("starts lazily and shares an authenticated loopback endpoint for concurrent requests", async () => {
    vi.stubEnv("LLAMA_ARG_MODEL_URL", "http://example.test/unexpected.gguf");
    vi.stubEnv("LLAMA_API_KEY", "env-token");
    expect(spawn).not.toHaveBeenCalled();
    const endpoint = runtime.endpoint(options);
    expect(runtime.endpoint({ ...options, contextSize: 2048, pooling: "last" })).toBe(endpoint);

    await vi.waitFor(() => expect(workers).toHaveLength(1));
    const child = workers[0]!;
    const baseUrl = await child.listen();
    expect(await endpoint).toEqual({ baseUrl, apiKey: child.apiKey });
    const [executable, args, spawnOptions] = vi.mocked(spawn).mock.calls[0]!;
    expect(executable).toBe(options.executable);
    expect(args).toEqual(expect.arrayContaining([
      "--model", options.modelPath, "--host", "127.0.0.1", "--offline", "--embedding", "--pooling", "last",
    ]));
    expect(spawnOptions?.env?.LLAMA_ARG_MODEL_URL).toBeUndefined();
    expect(child.apiKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it("waits for the old same-kind process and supersedes intermediate starts", async () => {
    const embedding = runtime.endpoint(options);
    const decision = runtime.endpoint({ ...options, kind: "decision" });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const [original, otherKind] = workers as [FakeChild, FakeChild];
    await Promise.all([original.listen(), otherKind.listen()]);
    await Promise.all([embedding, decision]);

    const intermediate = runtime.endpoint({ ...options, modelPath: `${options.modelPath}.v2` });
    const cancelled = expect(intermediate).rejects.toThrow("本地模型已切换");
    const replacement = runtime.endpoint({ ...options, pooling: "cls", contextSize: 512 });
    expect(original.kill).toHaveBeenCalledOnce();
    expect(otherKind.kill).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(workers).toHaveLength(2);

    await original.exit();
    await cancelled;
    await vi.waitFor(() => expect(workers).toHaveLength(3));
    const next = workers[2]!;
    await next.listen();
    expect((await replacement).apiKey).not.toBe((await embedding).apiKey);
    const args = vi.mocked(spawn).mock.calls[2]![1];
    expect(args).toEqual(expect.arrayContaining(["--pooling", "cls", "--ctx-size", "512", "--ubatch-size"]));
    expect(runtime.endpoint({ ...options, kind: "decision" })).toBe(decision);
  });

  it("invalidates an exited worker and rejects a replacement that accepts anonymous requests", async () => {
    const endpoint = runtime.endpoint(options);
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    await workers[0]!.listen();
    await endpoint;
    await workers[0]!.exit(1);

    const unsafe = runtime.endpoint(options);
    const rejection = expect(unsafe).rejects.toThrow("本地模型服务未通过鉴权检查");
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const next = workers[1]!;
    await next.listen(false);
    await vi.waitFor(() => expect(next.kill).toHaveBeenCalledOnce());
    await next.exit();
    await rejection;
  });

  it("reports startup diagnostics and redacts the key on failure", async () => {
    const started = runtime.endpoint(options);
    const rejection = started.catch((error: Error) => error.message);
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    const child = workers[0]!;
    child.stderr.write(`llama_model_load: invalid GGUF (${child.apiKey})\n`);
    await child.exit(1);
    const message = await rejection;
    expect(message).toContain("invalid GGUF");
    expect(message).not.toContain(child.apiKey);
  });

  it("stops a hung startup on expiry and refuses new work after disposal", async () => {
    vi.useFakeTimers();
    const started = runtime.endpoint(options);
    const rejection = expect(started).rejects.toThrow("本地模型服务在 90 秒内未就绪");
    await vi.advanceTimersByTimeAsync(90_000);
    expect(workers[0]!.kill).toHaveBeenCalledWith("SIGKILL");
    await workers[0]!.exit();
    await rejection;

    const queued = runtime.endpoint(options);
    const disposed = expect(queued).rejects.toThrow("本地模型服务已关闭");
    runtime.dispose();
    await disposed;
    await expect(runtime.endpoint(options)).rejects.toThrow("本地模型服务已关闭");
    expect(spawn).toHaveBeenCalledOnce();
  });
});
