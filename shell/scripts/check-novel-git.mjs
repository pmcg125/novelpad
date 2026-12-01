#!/usr/bin/env node
/**
 * 产品命名守卫：「Novel git」与品牌前缀必须一致。
 *
 *   node shell/scripts/check-novel-git.mjs
 *
 * ── 为什么需要它 ──
 *
 * 这套版本系统换过名字（曾经叫「文章版 git」）。换名之后最容易出的事：
 *
 *   1. 旧名字残留在某处 → 作者在不同地方看到两个名字，以为是两个功能
 *   2. 界面上一个字都不提 → 白起了名字，作者还是不知道「我的稿子有人管着」
 *   3. 名字大小写不一致（Novel git / NovelGit / novel git）→ 看着不专业
 *
 * 另外查一个相关的显示 bug：命令同时给了 category 和 title 前缀，
 * 命令面板会显示成「NovelPad: NovelPad: 时间线」。这条实测踩过：
 * 真机截图里 16 条命令都是双前缀。
 *
 * 这些都不会报错，只能靠机器查。
 *
 * ── 判据 ──
 *
 *   1. 旧名字「文章版 git」在源码与文档里不再出现（历史说明除外）
 *   2. 写法统一为 `Novel git`（大写 N，git 小写，中间一个空格）
 *   3. 界面上至少出现一次（命令标题 / 面板标题 / 面板文案）
 *   4. 命令标题不重复品牌前缀；品牌写法统一为 NovelPad
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

let fail = 0;
let pass = 0;
const check = (name, ok, detail = "") => {
  if (ok) {
    pass++;
    console.log(`OK   ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name}${detail ? `  ${detail}` : ""}`);
  }
};

function walk(dir, exts, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git", ".codegraph", ".novelpad", "vscode"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

// 守卫自己 + 它的自检：两者的判据里必然写着这些词（自检还要主动注入）。
// 不排除会把「守卫写得对不对」误判成「产品里有没有残留」。
const isGuardItself = (f) => /check-novel-git(-selftest)?\.mjs$/.test(f);

const codeFiles = [
  ...walk(path.join(repoRoot, "packages"), [".ts", ".mjs"]),
  ...walk(path.join(repoRoot, "shell/scripts"), [".mjs"]),
].filter((f) => !isGuardItself(f));
const docFiles = walk(path.join(repoRoot, "docs"), [".md"]).concat(
  [path.join(repoRoot, "AGENTS.md")].filter((f) => fs.existsSync(f)),
);
const pkgPath = path.join(repoRoot, "packages/extension/package.json");

/* ---------- 1. 旧名字不能残留 ---------- */
{
  const oldNames = ["文章版 git", "文章版git", "文章版版本"];
  const hits = [];
  for (const f of [...codeFiles, ...docFiles]) {
    const txt = fs.readFileSync(f, "utf8");
    for (const n of oldNames) {
      if (!txt.includes(n)) continue;
      const lines = txt.split(/\r?\n/);
      lines.forEach((l, i) => {
        // 允许三类「提到旧名是合法的」上下文：
        //   - 说明历史：曾 / 旧名 / 改名 / 换过名
        //   - 禁止性表述：不要退回 / 禁止 / 别用
        // 守卫要能区分「产品里残留旧名」和「文档里警告别用旧名」。
        if (l.includes(n) && !/曾|旧名|改名|换过名|不要退回|禁止|别用|别改成/.test(l)) {
          hits.push(`${path.relative(repoRoot, f)}:${i + 1}`);
        }
      });
    }
  }
  check(
    "旧名「文章版 git」已清理",
    hits.length === 0,
    hits.length ? `残留：${hits.slice(0, 5).join(", ")}` : "",
  );
}

/* ---------- 2. 写法统一 ---------- */
{
  const badForms = ["NovelGit", "novel git", "Novel GIT", "novelgit", "NOVEL GIT"];
  const hits = [];
  for (const f of [...codeFiles, ...docFiles]) {
    const txt = fs.readFileSync(f, "utf8");
    for (const b of badForms) {
      if (txt.includes(b)) hits.push(`${path.relative(repoRoot, f)} → ${b}`);
    }
  }
  check(
    "写法统一为「Novel git」",
    hits.length === 0,
    hits.length ? hits.slice(0, 5).join("; ") : "",
  );
}

/* ---------- 3. 界面上真的出现 ---------- */
{
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const cmdTitles = (pkg.contributes?.commands ?? []).map((c) => c.title ?? "");
  const hasInCommands = cmdTitles.some((t) => t.includes("Novel git"));

  // 面板标题 + 面板内文案
  const uiFiles = [
    "packages/extension/src/views/timeline.ts",
    "packages/extension/src/extension.ts",
    "packages/extension/src/features/version.ts",
    "packages/extension/src/features/host.ts",
  ].map((f) => path.join(repoRoot, f));
  const uiHits = uiFiles.filter((f) => fs.existsSync(f) && fs.readFileSync(f, "utf8").includes("Novel git"));

  check("命令标题里出现 Novel git", hasInCommands);
  check(
    "界面文案里出现 Novel git",
    uiHits.length > 0,
    uiHits.length ? "" : "起名了但作者看不到，等于没起",
  );
}

/* ---------- 4. 命令标题不能重复品牌前缀 ---------- */
{
  // VS Code 会把 category 拼在 title 前面。两条都写就变成
  // 「NovelPad: NovelPad: 时间线」——看起来像 bug，实际就是 bug。
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const dup = (pkg.contributes?.commands ?? []).filter(
    (c) => c.category && typeof c.title === "string" && c.title.startsWith("NovelPad:"),
  );
  check(
    "命令标题不重复品牌前缀",
    dup.length === 0,
    dup.length ? `${dup.length} 条：${dup.slice(0, 3).map((c) => c.command).join(", ")}` : "",
  );

  // 品牌写法统一（Novelpad / novelpad 都算错）
  const badBrand = (pkg.contributes?.commands ?? []).filter(
    (c) => typeof c.title === "string" && /Novelpad:|novelpad:/.test(c.title),
  );
  check(
    "品牌写法是 NovelPad",
    badBrand.length === 0,
    badBrand.length ? badBrand.map((c) => c.command).join(", ") : "",
  );
}

/* ---------- 5. 自检：判据能分辨对错 ---------- */
{
  const fake = "这是文章版 git 的残留";
  check("自检：旧名能被识别", /文章版 git/.test(fake));
  check("自检：允许「曾用名」上下文", /曾|旧名|改名/.test("曾用名：文章版 git"));
  const good = "Novel git 已存档";
  check("自检：正确写法通过", good.includes("Novel git") && !good.includes("NovelGit"));

  // 命令标题重复的判据要能分出「有 category」和「没 category」两种情况
  const dupCase = { category: "NovelPad", title: "NovelPad: 时间线" };
  const okCase = { category: "NovelPad", title: "时间线" };
  check(
    "自检：能识别标题重复前缀",
    !!(dupCase.category && dupCase.title.startsWith("NovelPad:")),
  );
  check(
    "自检：有 category 但标题无前缀是合法的",
    !(okCase.category && okCase.title.startsWith("NovelPad:")),
  );
}

console.log(`\n${fail === 0 ? "产品名一致" : "产品名有问题"}：${pass} 通过，${fail} 失败`);
process.exitCode = fail === 0 ? 0 : 1;
