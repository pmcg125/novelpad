#!/usr/bin/env node
/**
 * 校验文档链接有效 + 索引完整性。
 *
 *   node shell/scripts/check-docs.mjs
 *
 * ── 为什么需要它 ──
 *
 * 文档索引的价值在于「找得到」。两类失效都很隐蔽：
 *
 *   1. **失效链接**：指向不存在的文件。比没有链接更糟——它让人以为
 *      那件事已经有人写过，于是不再去查。
 *   2. **未登记的文档**：新写了文档但没加进 `docs/INDEX.md`。等于不存在。
 *      上下文压缩后，没人会想起去翻一个不知道存在的东西。
 *
 * 这两类都不会报错，只能靠机器查。
 *
 * ── 判据 ──
 *
 *   1. docs/*.md 与根 AGENTS.md 里的相对链接都指向真实文件
 *   2. docs/ 下的每个 .md 都出现在 INDEX.md 里（被引用或被列出）
 *   3. INDEX.md 必须包含几个关键条目的指向（HANDOFF / LESSONS / STATUS）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const docsDir = path.join(repoRoot, "docs");

let bad = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) bad++;
};

/* ---------- 收集所有 md ---------- */
const docs = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".md")) docs.push(p);
  }
})(docsDir);

const extras = ["AGENTS.md"].map((f) => path.join(repoRoot, f)).filter((f) => fs.existsSync(f));
const all = [...docs, ...extras];

/* ---------- 1. 链接有效性 ---------- */
const linkRe = /\[([^\]]*)\]\(([^)]+)\)/g;
let brokenCount = 0;
for (const f of all) {
  const text = fs.readFileSync(f, "utf8");
  const rel = path.relative(repoRoot, f);
  let m;
  while ((m = linkRe.exec(text)) !== null) {
    const target = m[2].trim();
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const clean = target.split("#")[0];
    if (!clean) continue;
    const resolved = path.resolve(path.dirname(f), clean);
    if (!fs.existsSync(resolved)) {
      console.log(`  ✗ ${rel}: [${m[1]}](${target}) 指向不存在的文件`);
      brokenCount++;
    }
  }
}
check("文档相对链接都有效", brokenCount === 0, brokenCount ? `${brokenCount} 个失效` : `${all.length} 个文件`);

/* ---------- 2. 每个文档都被 INDEX 引用 ---------- */
const indexPath = path.join(docsDir, "INDEX.md");
if (!fs.existsSync(indexPath)) {
  check("docs/INDEX.md 存在", false);
} else {
  check("docs/INDEX.md 存在", true);
  const indexText = fs.readFileSync(indexPath, "utf8");

  const unlisted = [];
  for (const f of docs) {
    const base = path.basename(f);
    if (base === "INDEX.md") continue; // 自己不用登记自己
    // INDEX 里可以用相对路径或纯文件名引用
    if (indexText.includes(base)) continue;
    unlisted.push(path.relative(docsDir, f));
  }
  check(
    "所有 docs 都被 INDEX 登记",
    unlisted.length === 0,
    unlisted.length ? `未登记：${unlisted.join(", ")}` : `${docs.length - 1} 个`,
  );

  /* ---------- 3. 关键条目必须在索引里 ---------- */
  const required = ["HANDOFF.md", "LESSONS.md", "STATUS.md", "PLAN.md"];
  const missing = required.filter((r) => !indexText.includes(r));
  check("INDEX 含关键文档条目", missing.length === 0, missing.length ? `缺：${missing.join(", ")}` : required.join(" / "));
}

/* ---------- 汇总 ---------- */
console.log("");
if (bad) {
  console.error(`文档检查失败 ${bad} 项。`);
  console.error("找不到的文档等于不存在——上下文压缩后没人会想起翻它。");
  process.exit(1);
}
console.log("文档链接与索引完整");