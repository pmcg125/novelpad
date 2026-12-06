import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DECISION_MODELS } from "./catalog";
import { downloadModel } from "./download";

const bytes = Buffer.from("GGUF 模型夹具");
const model = {
  ...DECISION_MODELS[0]!,
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
};

async function withDestination(run: (destination: string, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "novelpad-download-"));
  try {
    await run(join(dir, "model.gguf"), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("downloadModel", () => {
  it("只在校验成功后发布文件，按魔搭、HF 镜像的顺序回退", async () => {
    await withDestination(async (destination, dir) => {
      const request = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(new Uint8Array(bytes.length)))
        .mockResolvedValueOnce(new Response(new Uint8Array(bytes)));
      const report = vi.fn();
      await downloadModel(model, destination, new AbortController().signal, report, request);
      expect(request.mock.calls.map(([url]) => url)).toEqual(model.sources.map(({ url }) => url));
      expect(await readFile(destination)).toEqual(bytes);
      expect(await readdir(dir)).toEqual(["model.gguf"]);
      expect(report).toHaveBeenLastCalledWith("HF 镜像", bytes.length);

      request.mockClear();
      await downloadModel(model, destination, new AbortController().signal, report, request);
      expect(request).not.toHaveBeenCalled();
    });
  });

  it("镜像全部失败时保留两个错误原因并清除临时文件", async () => {
    await withDestination(async (destination, dir) => {
      const request = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("", { status: 503 }))
        .mockResolvedValueOnce(new Response(new Uint8Array([0])));
      await expect(downloadModel(model, destination, new AbortController().signal, () => {}, request))
        .rejects.toThrow(/魔搭社区.+HTTP 503.+HF 镜像.+校验失败/);
      expect(await readdir(dir)).toEqual([]);
    });
  });

  it("传输中取消会清除临时文件且不尝试下一个镜像", async () => {
    await withDestination(async (destination, dir) => {
      const controller = new AbortController();
      const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(new Uint8Array(bytes)));
      await expect(downloadModel(model, destination, controller.signal, (_source, received) => {
        if (received) controller.abort();
      }, request)).rejects.toMatchObject({ name: "AbortError" });
      expect(request).toHaveBeenCalledTimes(1);
      expect(await readdir(dir)).toEqual([]);
    });
  });
});
