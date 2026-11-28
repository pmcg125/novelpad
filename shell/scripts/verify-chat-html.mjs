/**
 * 验证 chat.ts 生成的 webview HTML 语法正确。
 * 做法：把 shell() 的返回字符串里的 <script> 抽出来，用 new Function 编译（不执行），
 * 语法错会直接抛。同时检查模板字面量里有没有残留的反引号问题。
 */
import fs from "node:fs";

const src = fs.readFileSync("packages/extension/src/copilot/chat.ts", "utf8");

// 抽出 shell() 里的 HTML 模板：从 `<!DOCTYPE html>` 到结尾的 `;`
const m = src.match(/return `<!DOCTYPE html>[\s\S]*?<\/html>`;/);
if (!m) {
  console.error("找不到 HTML 模板");
  process.exit(1);
}
let tpl = m[0].replace(/^return /, "").replace(/;$/, "");

// 模拟 TS 模板字面量求值：把 ${...} 插值替换掉。shell() 里唯一的插值是 ${style}。
// 直接在 Node 里 eval 这个模板字面量即可（style 在 shell() 里定义，这里给个占位）。
const style = ":root{}";
const html = eval(tpl);

// 抽出 <script> 内容
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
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
const need = ["book", "chapter", "model", "clear", "warn", "log", "sug", "input", "send"];
const missing = need.filter((id) => !html.includes(`id="${id}"`));
if (missing.length) {
  console.error("FAIL  缺元素 id:", missing.join(", "));
  process.exit(1);
}
console.log(`OK  ${need.length} 个关键元素都在`);

// 检查 postMessage 的 type 与宿主 onMessage 对齐
const hostTypes = ["ready", "setkey", "clear", "stop", "insert", "ask"];
const viewSends = [...js.matchAll(/postMessage\(\{\s*type:\s*"(\w+)"/g)].map((x) => x[1]);
const unmatched = viewSends.filter((t) => !hostTypes.includes(t));
console.log("视图发出的 type:", [...new Set(viewSends)].join(", "));
console.log("宿主未处理的:", unmatched.length ? unmatched.join(", ") : "无");
if (unmatched.length) { console.error("FAIL  有视图消息宿主不接"); process.exit(1); }
console.log("OK  消息协议对齐");
