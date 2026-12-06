import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";

const LOOPBACK = "127.0.0.1";
const STARTUP_TIMEOUT_MS = 90_000;
const LISTENING = /\blistening on http:\/\/127\.0\.0\.1:(\d{1,5})(?=\s)/;

interface RuntimeOptions {
  executable: string;
  kind: "embedding" | "decision";
  modelPath: string;
  pooling?: "cls" | "last";
  contextSize?: number;
}

interface ModelEndpoint {
  baseUrl: string;
  apiKey: string;
}

interface ModelRun {
  options: RuntimeOptions & { contextSize: number };
  controller: AbortController;
  previousStopped?: Promise<void>;
  endpoint?: Promise<ModelEndpoint>;
  worker?: { child: ChildProcess; stopped: Promise<void> };
}

export class LocalModelRuntime {
  private readonly models = new Map<RuntimeOptions["kind"], ModelRun>();
  private disposed = false;

  endpoint(requested: RuntimeOptions): Promise<ModelEndpoint> {
    if (this.disposed) return Promise.reject(new Error("本地模型服务已关闭"));
    const contextSize = requested.contextSize ?? (requested.kind === "embedding" ? 2048 : 4096);
    if (!requested.executable || !requested.modelPath || !Number.isSafeInteger(contextSize) || contextSize <= 0) {
      return Promise.reject(new Error("本地模型的运行程序、权重路径或上下文长度无效"));
    }
    const options = {
      ...requested,
      executable: resolve(requested.executable),
      modelPath: resolve(requested.modelPath),
      pooling: requested.kind === "embedding" ? requested.pooling ?? "last" : undefined,
      contextSize,
    };
    const current = this.models.get(options.kind);
    if (current?.endpoint && current.options.executable === options.executable
      && current.options.modelPath === options.modelPath && current.options.pooling === options.pooling
      && current.options.contextSize === options.contextSize) {
      return current.endpoint;
    }

    const run: ModelRun = {
      options,
      controller: new AbortController(),
      previousStopped: current && this.stop(current, new Error("本地模型已切换")),
    };
    this.models.set(options.kind, run);
    run.endpoint = this.start(run).catch(async (error: unknown) => {
      await this.stop(run, error);
      this.forget(run);
      throw error;
    });
    return run.endpoint;
  }

  dispose(): void {
    this.disposed = true;
    for (const run of this.models.values()) this.stop(run, new Error("本地模型服务已关闭"));
    this.models.clear();
  }

  private stop(run: ModelRun, reason: unknown): Promise<void> | undefined {
    if (!run.controller.signal.aborted) {
      run.controller.abort(reason);
      run.worker?.child.kill("SIGKILL");
    }
    return run.worker?.stopped ?? run.previousStopped;
  }

  private forget(run: ModelRun): void {
    if (this.models.get(run.options.kind) === run) this.models.delete(run.options.kind);
  }

  private async start(run: ModelRun): Promise<ModelEndpoint> {
    await run.previousStopped;
    const { options, controller } = run;
    const { signal } = controller;
    signal.throwIfAborted();

    const apiKey = randomBytes(32).toString("hex");
    const threads = String(Math.min(4, availableParallelism()));
    const args = [
      "--model", options.modelPath,
      "--host", LOOPBACK,
      "--port", "0",
      "--ctx-size", String(options.contextSize),
      "--threads", threads,
      "--threads-batch", threads,
      "--parallel", "1",
      "--n-gpu-layers", "0",
      "--offline",
      "--no-webui",
      "--log-colors", "off",
    ];
    if (options.kind === "embedding") {
      // Embedding inputs must fit the physical batch as well as the context.
      args.push("--embedding", "--pooling", options.pooling ?? "last",
        "--batch-size", String(options.contextSize), "--ubatch-size", String(options.contextSize));
    }
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^LLAMA_(?:ARG_|API_KEY$)/i.test(key)));
    const child = spawn(options.executable, args, {
      cwd: dirname(options.executable),
      env: { ...env, LLAMA_API_KEY: apiKey },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let output = "";
    let childError: Error | undefined;
    const failure = (message: string): Error => {
      const details = output.replaceAll(apiKey, "[已隐藏]").trim();
      return new Error(details ? `${message}\n${details}` : message);
    };
    child.on("error", (error) => { childError = error; });
    run.worker = {
      child,
      stopped: new Promise<void>((complete) => {
        child.once("close", (code, exitSignal) => {
          if (!signal.aborted) {
            const reason = childError ? `启动失败，${childError.message}` : `已退出（${exitSignal ?? code}）`;
            controller.abort(failure(`本地模型服务${reason}`));
          }
          this.forget(run);
          complete();
        });
      }),
    };

    const timer = setTimeout(() => this.stop(run, failure("本地模型服务在 90 秒内未就绪")), STARTUP_TIMEOUT_MS);
    try {
      const port = await waitForPort(child, signal, (chunk) => { output = (output + chunk).slice(-2000); });
      // The pinned server reports its OS-assigned port after loading the model.
      // Confirm its private endpoint accepts the generated key before handing it to callers.
      const status = await requestStatus(port, signal, apiKey);
      const anonymous = await requestStatus(port, signal);
      signal.throwIfAborted();
      if (status !== 200 || anonymous !== 401) throw failure("本地模型服务未通过鉴权检查");
      return { baseUrl: `http://${LOOPBACK}:${port}/v1`, apiKey };
    } finally {
      clearTimeout(timer);
    }
  }
}

function waitForPort(child: ChildProcess, signal: AbortSignal, appendOutput: (chunk: string) => void): Promise<number> {
  return new Promise((complete, reject) => {
    let finished = false;
    const onAbort = () => {
      finished = true;
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });

    for (const stream of [child.stdout, child.stderr]) {
      let suffix = "";
      stream?.setEncoding("utf8").on("data", (chunk: string) => {
        appendOutput(chunk);
        if (finished) return;
        const buffered = suffix + chunk;
        suffix = buffered.slice(-80);
        const port = Number(LISTENING.exec(buffered)?.[1]);
        if (!port || port > 65535) return;
        finished = true;
        signal.removeEventListener("abort", onAbort);
        complete(port);
      });
    }
  });
}

function requestStatus(port: number, signal: AbortSignal, apiKey?: string): Promise<number | undefined> {
  return new Promise((complete) => {
    const req = request({
      hostname: LOOPBACK,
      port,
      path: "/props",
      signal,
      agent: false,
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    }, (response) => {
      response.once("error", () => complete(undefined));
      response.once("end", () => complete(response.statusCode));
      response.resume();
    });
    const timer = setTimeout(() => req.destroy(), 1500);
    req.once("close", () => clearTimeout(timer));
    req.once("error", () => complete(undefined));
    req.end();
  });
}
