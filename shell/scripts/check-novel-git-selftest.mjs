#!/usr/bin/env node
/**
 * check-novel-git.mjs 的判据自检。
 *
 *   node shell/scripts/check-novel-git-selftest.mjs
 *
 * ── 为什么要自检 ──
 *
 * 只会报红的守卫比没有守卫更糟：真问题会被淹在噪声里。
 * 更糟的是**假绿**——守卫永远通过，谁也不知道它其实没在查东西。
 *
 * 这个自检证明三件事：
 *   1. 有问题时必须红（旧名残留、写法不一致、界面没名字）
 *   2. 红的时候要说清原因（否则作者只会看到一句 FAIL）
 *   3. 改回后必须重新绿（双向验证，防止「红一次就再不绿」）
 *
 * 做法：把仓库的 packages/ docs/ shell/scripts/ 复制到临时目录，
 * 在副本上注入错误再跑守卫。不碰真实工作区。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "np-guard-"));

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    // .vscode-test 里是 vscode 测试缓存，路径极深（Windows MAX_PATH），
    // 而且守卫根本不看它。复制它只会让临时目录删不掉。
    if (["node_modules", "dist", ".git", ".codegraph", ".novelpad", ".vscode-test"].includes(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

let pass = 0;
let fail = 0;
const t = (name, ok, extra = "") => {
  if (ok) {
    pass++;
    console.log(`OK   ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name}${extra ? `  ${extra}` : ""}`);
  }
};

try {
  // 复制判据涉及的所有目录（守卫用 repoRoot 相对定位）
  for (const sub of ["packages", "docs", "shell/scripts"]) {
    copyDir(path.join(repoRoot, sub), path.join(TMP, sub));
  }
  const agents = path.join(repoRoot, "AGENTS.md");
  if (fs.existsSync(agents)) fs.copyFileSync(agents, path.join(TMP, "AGENTS.md"));

  const guardPath = path.join(TMP, "shell/scripts/check-novel-git.mjs");
  if (!fs.existsSync(guardPath)) {
    console.error("FAIL 副本里找不到守卫脚本");
    process.exit(1);
  }

  const runGuard = () => {
    try {
      const out = execFileSync(process.execPath, [guardPath], {
        encoding: "utf8",
        cwd: TMP,
        timeout: 60_000,
      });
      return { code: 0, out };
    } catch (e) {
      return { code: e.status ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  };

  /* ---------- 基线 ---------- */
  {
    const r = runGuard();
    t("干净副本通过", r.code === 0, `exit=${r.code}`);
  }

  /* ---------- 1. 旧名残留 ---------- */
  {
    const f = path.join(TMP, "packages/core/src/version/layout.ts");
    const orig = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, `${orig}\n// 文章版 git 的旧注释\n`, "utf8");
    const r = runGuard();
    t("旧名残留必红", r.code !== 0, `exit=${r.code}`);
    t(
      "红时指明是旧名问题",
      /旧名|文章版/.test(r.out),
      (r.out.split(/\r?\n/).find((l) => l.includes("FAIL")) ?? "").slice(0, 80),
    );
    fs.writeFileSync(f, orig, "utf8");
  }

  /* ---------- 2. 写法不一致 ---------- */
  {
    const f = path.join(TMP, "packages/core/src/version/index.ts");
    const orig = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, `${orig}\n// NovelGit 是错误写法\n`, "utf8");
    const r = runGuard();
    t("写法不一致必红", r.code !== 0, `exit=${r.code}`);
    fs.writeFileSync(f, orig, "utf8");
  }

  /* ---------- 3. 界面里没有名字 ---------- */
  {
    const pkgPath = path.join(TMP, "packages/extension/package.json");
    const pkgOrig = fs.readFileSync(pkgPath, "utf8");
    const pkg = JSON.parse(pkgOrig);
    for (const c of pkg.contributes.commands) {
      c.title = String(c.title).split("Novel git").join("改稿历史").trim();
    }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), "utf8");

    const uiFiles = [
      "packages/extension/src/views/timeline.ts",
      "packages/extension/src/extension.ts",
      "packages/extension/src/features/version.ts",
      "packages/extension/src/features/host.ts",
    ].map((x) => path.join(TMP, x));
    const origs = new Map();
    for (const f of uiFiles) {
      if (!fs.existsSync(f)) continue;
      const o = fs.readFileSync(f, "utf8");
      origs.set(f, o);
      fs.writeFileSync(f, o.split("Novel git").join("时间线"), "utf8");
    }

    const r = runGuard();
    t("界面里没有名字必红", r.code !== 0, `exit=${r.code}`);
    t("红时解释了为什么起名没用", /界面上|作者看不到|等于没起/.test(r.out), "");

    fs.writeFileSync(pkgPath, pkgOrig, "utf8");
    for (const [f, o] of origs) fs.writeFileSync(f, o, "utf8");
  }

  /* ---------- 4. 命令标题重复品牌前缀 ---------- */
  {
    const pkgPath2 = path.join(TMP, "packages/extension/package.json");
    const orig = fs.readFileSync(pkgPath2, "utf8");
    const pkg = JSON.parse(orig);
    const target = pkg.contributes.commands.find((c) => c.category === "NovelPad");
    if (target) {
      target.title = `NovelPad: ${target.title}`;
      fs.writeFileSync(pkgPath2, JSON.stringify(pkg, null, 2), "utf8");
      const r = runGuard();
      t("命令标题重复前缀必红", r.code !== 0, `exit=${r.code}`);
      t("红时指明是双前缀", /重复|前缀/.test(r.out), "");
      fs.writeFileSync(pkgPath2, orig, "utf8");
    } else {
      t("命令标题重复前缀必红", false, "找不到带 category 的命令，自检失效");
    }
  }

  /* ---------- 5. 改回后必须重新绿 ---------- */
  {
    const r = runGuard();
    t("改回后重新通过", r.code === 0, `exit=${r.code}`);
  }
} finally {
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    console.log(`（临时目录未能清理：${TMP}）`);
  }
}

console.log(
  `\n${fail === 0 ? "判据自检通过" : "判据自检失败"}：${pass} 通过，${fail} 失败`,
);
process.exitCode = fail === 0 ? 0 : 1;
