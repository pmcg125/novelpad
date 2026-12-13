// 检查实际注册的侧栏模板。只允许两个已知占位，避免在 CI 中执行扩展源码。
import fs from "node:fs";

const src = fs.readFileSync("packages/extension/src/copilot/chat-view.ts", "utf8");
const m = src.match(/return `(<!doctype html>[\s\S]*?<\/html>)`;/i);
if (!m) throw new Error("找不到助手模板");
const html = m[1].replaceAll("${nonce}", "probe").replaceAll("${MAX_QUESTION_LENGTH}", "2000");
if (html.includes("${") || html.includes("`")) throw new Error("模板出现未验证的插值或嵌套模板");
const scriptMatch = html.match(/<script nonce="probe">([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  console.error("HTML 里没有 <script>");
  process.exit(1);
}
const js = scriptMatch[1];

// 语法检查：new Function 编译但不执行
try {
  new Function(js);
  console.log("OK  webview 脚本语法正确");
} catch (e) {
  console.error("FAIL  webview 脚本语法错误:", e.message);
  // 打印出错附近内容
  const line = (e.stack.match(/<anonymous>:(\d+):(\d+)/) || [])[1];
  if (line) {
    const lines = js.split(/\r?\n/);
    console.error("  出错行附近:");
    for (let i = Math.max(0, +line - 2); i < Math.min(lines.length, +line + 1); i++) {
      console.error(`    ${i + 1}: ${lines[i]}`);
    }
  }
  process.exit(1);
}

// 检查 HTML 结构：关键元素 id 都在
const need = ["model", "clear", "history", "reference", "question", "send", "stop", "manuscript", "status", "setkey"];
const missing = need.filter((id) => !html.includes(`id="${id}"`));
if (missing.length) {
  console.error("FAIL  缺元素 id:", missing.join(", "));
  process.exit(1);
}
console.log(`OK  ${need.length} 个关键元素都在`);

// 检查 postMessage 的 type 与宿主 onMessage 对齐
const hostTypes = [...src.slice(0, src.indexOf("function renderHtml")).matchAll(/type === "(\w+)"/g)].map(m => m[1]);
const viewSends = [...js.matchAll(/postMessage\(\{\s*type:\s*"(\w+)"/g)].map((x) => x[1]);
const unmatched = ["ready", "setkey", "clear", "stop", "insert", "ask", "source", "manuscript", ...viewSends]
  .filter(t => !hostTypes.includes(t) || !viewSends.includes(t));
console.log("视图发出的 type:", [...new Set(viewSends)].join(", "));
console.log("宿主未处理的:", unmatched.length ? unmatched.join(", ") : "无");
if (unmatched.length) { console.error("FAIL  有视图消息宿主不接"); process.exit(1); }
console.log("OK  消息协议对齐");
