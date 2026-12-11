#!/usr/bin/env node
/** 对已检出的上游执行离线正反例，确认守卫读取 HEAD 并检查补丁上下文。 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const upstream = process.argv[2] && path.resolve(process.argv[2]);
if (!upstream) throw new Error("请指定已检出的上游源码目录");
const patch = fs.readFileSync(path.join(repo, "shell/patches/003-shell-defaults.patch"), "utf8");
const files = [...patch.matchAll(/^--- a\/(.+)$/gm)].map((match) => match[1]);
if (!files.length) throw new Error("无法从 003 补丁读取上游文件列表");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "np-patch-003-selftest-"));
try {
  const fixture = path.join(root, "upstream");
  fs.mkdirSync(fixture);
  for (const file of files) {
    const data = execFileSync("git", ["-C", upstream, "show", `HEAD:${file}`]);
    const dest = path.join(fixture, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
  }
  const git = (...args) => execFileSync("git", ["-C", fixture, ...args], { stdio: "pipe" });
  const commit = () => {
    git("add", "--all");
    git("-c", "user.name=NovelPad CI", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  };
  git("init", "-q");
  commit();
  const original = fs.readFileSync(path.join(fixture, "src/main.js"));

  // 对子进程禁用 fetch，确保传入本地仓库时没有隐藏的网络依赖。
  const offline = path.join(root, "offline.cjs");
  fs.writeFileSync(offline, 'globalThis.fetch = () => { throw new Error("unexpected network access"); };\n');
  const check = (name, expected) => {
    const result = spawnSync(process.execPath, [path.join(here, "verify-patch-003.mjs"), fixture], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: `--require="${offline.replaceAll("\\", "/")}"` },
    });
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const ok = expected === 0
      ? result.status === 0 && output.includes("OK   git apply --check 通过")
      : result.status !== 0 && output.includes("FAIL") && !output.includes("unexpected network access");
    if (!ok) throw new Error(`${name} 失败：退出码 ${result.status}\n${output}`);
    console.log(`OK   ${name}`);
  };

  // 工作树已经被 apply.mjs 修改，守卫必须从 HEAD 取原始文件。
  fs.writeFileSync(path.join(fixture, "src/main.js"), "工作树已被修改\n");
  check("工作树已修改时使用原始 HEAD，离线验证通过", 0);

  commit();
  check("HEAD 上游上下文损坏时必须失败", 1);
  fs.writeFileSync(path.join(fixture, "src/main.js"), original);
  commit();
  check("恢复 HEAD 后必须通过", 0);
  fs.writeFileSync(path.join(fixture, "src/main.js"), "工作树已被修改\n");
  commit();
  check("再次破坏 HEAD 必须重新失败", 1);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
