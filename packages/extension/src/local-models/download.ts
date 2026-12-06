import { createHash, randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import type { LocalModel } from "./catalog";

export function hasModelFile(path: string, bytes: number): boolean {
  try {
    const info = statSync(path);
    return info.isFile() && info.size === bytes;
  } catch {
    return false;
  }
}

export async function downloadModel(
  model: LocalModel,
  destination: string,
  signal: AbortSignal,
  report: (source: string, received: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  signal.throwIfAborted();
  if (hasModelFile(destination, model.bytes)) return;
  await mkdir(dirname(destination), { recursive: true });
  const partial = `${destination}.${randomUUID()}.part`;
  const errors: string[] = [];

  for (const source of model.sources) {
    signal.throwIfAborted();
    report(source.label, 0);
    try {
      await transfer(source.url, partial, model, signal, (received) => report(source.label, received), fetchImpl);
    } catch (error) {
      signal.throwIfAborted();
      errors.push(`${source.label}（${error instanceof Error ? error.message : String(error)}）`);
      continue;
    }

    try {
      signal.throwIfAborted();
      if (!hasModelFile(destination, model.bytes)) await rename(partial, destination);
      return;
    } catch (error) {
      // 另一窗口可能在这次改名前刚校验并安装了同一份权重。
      signal.throwIfAborted();
      if (hasModelFile(destination, model.bytes)) return;
      throw error;
    } finally {
      await rm(partial, { force: true });
    }
  }
  throw new Error(errors.join("、"));
}

async function transfer(
  url: string,
  partial: string,
  model: LocalModel,
  signal: AbortSignal,
  report: (received: number) => void,
  fetchImpl: typeof fetch,
): Promise<void> {
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = new Error("连接或传输等待超过 45 秒");
  const idle = setTimeout(() => request.abort(timeout), 45_000);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  try {
    signal.throwIfAborted();
    const response = await fetchImpl(url, { signal: request.signal });
    reader = response.body?.getReader();
    if (response.status !== 200 || !reader) throw new Error(`下载请求失败（HTTP ${response.status}）`);
    const size = response.headers.get("content-length");
    if (size !== null && Number(size) !== model.bytes) throw new Error("响应大小与模型清单不符");

    const hash = createHash("sha256");
    const file = await open(partial, "wx");
    let received = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        request.signal.throwIfAborted();
        if (done) break;
        idle.refresh();
        received += value.byteLength;
        if (received > model.bytes) throw new Error("模型文件超过预期大小");
        hash.update(value);
        await file.writeFile(value);
        report(received);
      }
    } finally {
      await file.close();
    }
    if (received !== model.bytes || hash.digest("hex") !== model.sha256) {
      throw new Error("模型大小或 SHA-256 校验失败");
    }
  } catch (error) {
    await rm(partial, { force: true });
    if (request.signal.reason === timeout) throw timeout;
    throw error;
  } finally {
    clearTimeout(idle);
    signal.removeEventListener("abort", cancel);
    if (reader) await reader.cancel().catch(() => undefined);
  }
}
