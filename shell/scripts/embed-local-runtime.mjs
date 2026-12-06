#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { listEntries, readEntry } from "./lib/zip.mjs";

const VERSION = "b11000";
const ARCHIVE = `llama-${VERSION}-bin-win-cpu-x64.zip`;
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}/${ARCHIVE}`;
const RELEASE_SHA = "b6f6896d2e98c8af9ec89b2e05db05f469f295019a62446aa7472ce2b52abb29";
const LICENSE = `https://raw.githubusercontent.com/ggml-org/llama.cpp/${VERSION}/LICENSE`;
const LICENSE_SHA = "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d";
const REQUIRED = [
  "llama-server.exe", "llama-server-impl.dll", "llama-common.dll", "llama.dll", "mtmd.dll",
  "ggml.dll", "ggml-base.dll", "ggml-cpu-x64.dll", "libomp.dll", "LICENSE-LLVM-OpenMP",
];

async function fetchVerified(url, sha256) {
  let bytes;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await wait(1000 * attempt);
    }
  }
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`SHA-256 不匹配：${url}`);
  return bytes;
}

const app = process.argv[2];
if (!app || !(await stat(app)).isDirectory()) throw new Error("请指定已构建的 resources/app 目录");
const [archive, license] = await Promise.all([fetchVerified(RELEASE, RELEASE_SHA), fetchVerified(LICENSE, LICENSE_SHA)]);
const files = listEntries(archive).filter(({ name }) => REQUIRED.includes(name) || /^ggml-cpu-[\w-]+\.dll$/.test(name));
for (const name of REQUIRED) {
  if (!files.some((entry) => entry.name === name)) throw new Error(`llama.cpp 发行包缺少 ${name}`);
}
const runtime = path.resolve(app, "novelpad-runtime");
await mkdir(runtime, { recursive: true });
await Promise.all([
  ...files.map((entry) => writeFile(path.join(runtime, entry.name), readEntry(archive, entry))),
  writeFile(path.join(runtime, "LICENSE-llama.cpp"), license),
]);
if (process.platform === "win32" && process.arch === "x64") {
  execFileSync(path.join(runtime, "llama-server.exe"), ["--version"], { cwd: runtime, windowsHide: true, timeout: 10_000 });
}
console.log(`已内置 llama.cpp ${VERSION} Windows x64 CPU 引擎（${files.length} 个运行时文件）`);
