#!/usr/bin/env node
/**
 * 对构建产物做「首启动」验收。
 *
 *   node shell/scripts/verify-first-run.mjs <应用根目录> [--expect zh-cn] [--legacy-locale]
 *
 * `--expect zh-cn`：要求界面必须是中文（壳产物用）
 * `--legacy-locale`：使用没有 locale 的旧配置、失效的中文包路径和不完整缓存，验证升级启动。
 * 省略：只要求窗口能起来、扩展激活、主题生效（装到标准 VS Code 时用不上）
 *
 * ── 为什么必须真跑一次 ──
 *
 * 前面所有静态检查都只能证明「构建产物里包含这些默认值」。而用户看到的
 * 是运行结果，中间隔着三层容易静默失效的东西：
 *
 *   · bootstrap 执行了，但读的是别的路径（argv.json 不在 userData 下）
 *   · 语言包放进 extensions/ 了，但目录名和 manifest.name 不一致
 *   · 主题最后生效了，但启动画面或第一帧仍使用 VS Code 配色
 *
 * 这三种都不会报错，界面只是「看起来没做」。只有真启动一次、读真实
 * 计算值才能确认。
 *
 * ── 为什么要用 CDP 而不是截图 ──
 *
 * 截屏拿到的是屏幕上最上层的窗口。CI 机器上可能什么都没有，开发机上
 * 终端会盖住应用。`Page.captureScreenshot` 截的是渲染器自己的画面，
 * 而且能顺手读到 `--vscode-*` 的计算值和 DOM 结构（比如居中版式那两个
 * margin），这些比「看起来对不对」可靠得多。
 *
 * ── 为什么用 http.request 而不是 fetch ──
 *
 * Node 的 fetch（undici）在慢启动场景下会假性报 `fetch failed` /
 * `ECONNREFUSED`，而同一端口用 http 请求是通的。踩过两次，都在
 * 「等待窗口起来」这种长时间轮询里。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { hasChineseLocaleTemplate, workspaceTrustDefault } from "./lib/shell-defaults.mjs";

/* ============================================================
 * 参数
 * ============================================================ */
const argv = process.argv.slice(2);
const appDir = argv.find((a) => !a.startsWith("--"));
const expectIdx = argv.indexOf("--expect");
const legacyLocale = argv.includes("--legacy-locale");
const expectLocale = legacyLocale ? "zh-cn" : expectIdx >= 0 ? argv[expectIdx + 1] : null;
const expectStudio = Boolean(expectLocale);
const portIdx = argv.indexOf("--port");
const PORT = portIdx >= 0 ? Number(argv[portIdx + 1]) : 9310;

if (typeof WebSocket !== "function") {
  console.error("首启动验收需要 Node.js 22 或以上的 WebSocket。");
  process.exit(2);
}

if (!appDir) {
  console.error("用法：verify-first-run.mjs <应用根目录> [--expect zh-cn] [--legacy-locale] [--port 9310]");
  process.exit(2);
}

const exe = path.join(path.dirname(path.dirname(appDir)), "NovelPad.exe");
const log = (s) => console.log(`[first-run] ${s}`);

/* ============================================================
 * 前置：产物必须真的含补丁
 *
 * 这一步不能省。如果产物没打补丁，后面「界面不是中文」会被误判成
 * bootstrap 有问题，而实际问题在构建阶段。
 * ============================================================ */
const outMain = path.join(appDir, "out", "main.js");
const wbPath = path.join(appDir, "out", "vs", "workbench", "workbench.desktop.main.js");
if (!fs.existsSync(outMain)) {
  console.error(`找不到 ${outMain}`);
  process.exit(3);
}
if (!fs.existsSync(exe)) {
  console.error(`找不到 ${exe}`);
  process.exit(3);
}

const mainSrc = fs.readFileSync(outMain, "utf8");
const hasBootstrap = mainSrc.includes("ensureNovelPadBootstrapSync") || mainSrc.includes("ensureNovelPadLanguagePacksSync");
const hasLocaleTpl = hasChineseLocaleTemplate(mainSrc);
const trust = workspaceTrustDefault(fs.existsSync(wbPath) ? fs.readFileSync(wbPath, "utf8") : "");

log(`产物静态检查：bootstrap=${hasBootstrap} locale模板=${hasLocaleTpl} 信任关闭=${trust.off}（${trust.detail}）`);
if (expectLocale && (!hasBootstrap || !hasLocaleTpl)) {
  console.error("产物里没有首启动补丁，运行验证没有意义（问题在构建阶段）");
  process.exit(4);
}

// Portable 模式把 argv.json、缓存和进程锁一起放进临时目录。
const portable = fs.mkdtempSync(path.join(os.tmpdir(), "np-firstrun-"));
const argvFile = path.join(portable, "argv.json");
const userData = path.join(portable, "user-data");
const languagePacksFile = path.join(userData, "languagepacks.json");
let legacyCachePath;
let installedChinesePackPath;
const legacyArgv = Buffer.from([
  "// 已有启动参数，作者没有配置界面语言",
  "{",
  '  "disable-hardware-acceleration": true,',
  '  "enable-crash-reporter": false',
  "}",
  "",
].join("\n"));
if (legacyLocale) {
  const template = JSON.parse(fs.readFileSync(path.join(appDir, "novelpad-languagepack.json"), "utf8"));
  const { commit } = JSON.parse(fs.readFileSync(path.join(appDir, "product.json"), "utf8"));
  const pack = template["zh-cn"];
  installedChinesePackPath = path.resolve(appDir, pack.translations.vscode);
  const staleTranslation = path.join(portable, "移走的旧安装", "main.i18n.json");
  // 与当前产品语言包同一个缓存键，目录存在却缺少已经解包的中文资源。
  legacyCachePath = path.join(userData, "clp", `${pack.hash}.zh-cn`, commit);
  fs.writeFileSync(argvFile, legacyArgv);
  fs.mkdirSync(legacyCachePath, { recursive: true });
  fs.writeFileSync(languagePacksFile, JSON.stringify({
    "zh-cn": { ...pack, translations: { vscode: staleTranslation } },
  }));
  fs.writeFileSync(path.join(path.dirname(legacyCachePath), "tcf.json"), JSON.stringify({ vscode: staleTranslation }));
}
log(`模拟${legacyLocale ? "升级后首次启动" : "首次安装"}：${portable}`);
const workDir = process.env.NP_WORKSPACE || "";
const startedAt = Date.now();
const app = spawn(exe, [
  ...(workDir ? [workDir] : []),
  `--remote-debugging-port=${PORT}`, "--skip-welcome", "--skip-release-notes",
], { env: { ...process.env, VSCODE_PORTABLE: portable }, stdio: "ignore", windowsHide: true });
app.on("error", (error) => log(`启动失败：${error.message}`));
process.on("exit", () => {
  if (!app.pid || app.exitCode !== null) return;
  try {
    execFileSync("taskkill.exe", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    // 应用可能已自行退出。
  }
});

/* ============================================================
 * 等窗口：轮询到真能连上，而不是睡固定秒数
 * ============================================================ */
const httpJson = (p) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path: p, method: "GET", timeout: 3000 }, (res) => {
      let b = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(b));
        } catch {
          reject(new Error("非 JSON 响应"));
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.end();
  });

let page = null;
while (Date.now() - startedAt < 90000 && app.pid && app.exitCode === null) {
  try {
    const list = await httpJson("/json/list");
    page = list.find((t) => t.type === "page" && /workbench/i.test(t.url)) ?? null;
    if (page) break;
  } catch {
    /* 端口还没开 */
  }
  await sleep(350);
}
log(`窗口就绪=${!!page}  耗时 ${Math.round((Date.now() - startedAt) / 1000)}s`);
function activationRecorded() {
  const logsDir = path.join(userData, "logs");
  if (!fs.existsSync(logsDir)) return false;
  for (const f of fs.readdirSync(logsDir, { recursive: true })) {
    if (!String(f).endsWith("exthost.log")) continue;
    if (/_doActivateExtension\s+novelpad\.novelpad/.test(fs.readFileSync(path.join(logsDir, String(f)), "utf8"))) return true;
  }
  return false;
}

/* ============================================================
 * 界面层证据
 * ============================================================ */
let info = null;
let sawEditorTips = false;
let shot = null;
const studioIsHome = (state) => state?.activeTab === "书房" &&
  (workDir ? state?.firstSidebarView === "书房" : state?.welcomeReady === true);
const studioFillsEditor = (state) => state?.studioFillsEditor === true && state?.editorTitleHeight === 0;
if (page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    let id = 0;
    const pending = new Map();
    const frames = new Map();
    const targets = new Set();
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      // 书房由独立的 Webview 渲染。工作台的标签可能比其内容早数秒出现。
      if (m.method === "Runtime.executionContextCreated" && m.params.context.auxData?.isDefault) {
        const { id, origin } = m.params.context;
        if (origin.startsWith("vscode-webview:")) frames.set([m.sessionId, id].join("/"), { id, session: m.sessionId });
      } else if (m.method === "Runtime.executionContextDestroyed") {
        frames.delete([m.sessionId, m.params.executionContextId].join("/"));
      } else if (m.method === "Runtime.executionContextsCleared" || m.method === "Target.detachedFromTarget") {
        const session = m.method === "Target.detachedFromTarget" ? m.params.sessionId : m.sessionId;
        for (const [key, frame] of frames) if (frame.session === session) frames.delete(key);
      }
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    });
    const send = (method, params = {}, sessionId) =>
      new Promise((res, reject) => {
        const i = ++id;
        const timer = setTimeout(() => {
          pending.delete(i);
          reject(new Error(`CDP ${method} 超时`));
        }, 10000);
        pending.set(i, (result) => {
          clearTimeout(timer);
          res(result);
        });
        ws.send(JSON.stringify({ id: i, method, params, sessionId }));
      });
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error("CDP WebSocket 连接超时")), 10000);
      ws.addEventListener("open", () => { clearTimeout(deadline); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(deadline); reject(new Error("CDP WebSocket 连接失败")); }, { once: true });
    });
    await send("Runtime.enable");
    await send("Page.enable");

    async function welcomeReady() {
      const { result } = await send("Target.getTargets");
      for (const t of result?.targetInfos ?? []) {
        if (t.type !== "iframe" || !t.url.startsWith("vscode-webview:") || targets.has(t.targetId)) continue;
        const attached = await send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
        if (!attached.result?.sessionId) continue;
        targets.add(t.targetId);
        await send("Runtime.enable", {}, attached.result.sessionId);
      }
      const expression = `[["newProject","新建作品"],["openFolder","打开已有作品"]].every(([action, label]) => {
        const el = document.querySelector('button[data-a="' + action + '"]');
        if (!el || el.disabled || el.innerText.trim() !== label || typeof el.onclick !== "function") return false;
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.top < innerHeight && box.bottom > 0 &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      })`;
      for (const { id, session } of frames.values()) {
        const r = await send("Runtime.evaluate", { expression, contextId: id, returnByValue: true }, session);
        if (r.result?.result?.value === true) return true;
      }
      return false;
    }

    // 注意：主题变量挂在 .monaco-workbench 上，不是 documentElement。
    // 读 :root 会拿到空字符串，看起来像「主题没生效」。
    const probe = [
      "(() => {",
      "  if (!document.documentElement || !document.body) return null;",
      "  const wb = document.querySelector('.monaco-workbench');",
      "  const cs = wb ? getComputedStyle(wb) : null;",
      "  const editorPart = document.querySelector('.part.editor');",
      "  const activeGroup = editorPart?.querySelector('.editor-group-container.active');",
      "  const editorTitle = activeGroup?.querySelector(':scope > .title');",
      "  const editorContent = activeGroup?.querySelector(':scope > .editor-container');",
      "  const text = document.body.innerText || '';",
      "  const menuButtons = [...document.querySelectorAll('.menubar-menu-button')];",
      "  const menus = menuButtons.filter(e => {",
      "    const { top, bottom, width, height } = e.getBoundingClientRect();",
      "    return width > 0 && height > 0 && top >= 0 && bottom <= innerHeight",
      "      && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });",
      "  }).map(e => e.textContent.trim()).filter(Boolean);",
      "  return {",
      "    lang: document.documentElement.lang,",
      "    editorTips: [...document.querySelectorAll('.editor-group-watermark, .editor-group-watermark-wrapper, .activitybar .codicon-source-control-view-icon')].some(e => e.clientWidth > 0 && e.clientHeight > 0 && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})),",
      "    menus,",
      "    menuLabels: menuButtons.map(e => e.getAttribute('aria-label') || e.textContent.trim()).filter(Boolean),",
      "    hasDeveloperView: [...document.querySelectorAll('.activitybar .action-label')].some(e => /^(运行和调试|运行与调试|测试|远程资源管理器|Run and Debug|Testing|Remote Explorer)(?:\\s|$)/i.test(e.getAttribute('aria-label') || '')),",
      "    firstSidebarView: document.querySelector('.part.sidebar .pane-header')?.textContent.trim(),",
      "    activeTab: editorTitle?.querySelector(':is(.tab.active, .single-tab.title-label) .label-name')?.textContent.trim(),",
      "    workbenchClass: wb ? wb.className : null,",
      "    editorBg: cs ? cs.getPropertyValue('--vscode-editor-background').trim() : null,",
      "    splashBg: performance.getEntriesByName('code/didShowPartsSplash')[0]?.detail?.background,",
      "    initialTheme: performance.getEntriesByName('novelpad/initialWorkbenchTheme')[0]?.detail,",
      "    margins: document.querySelectorAll('.centered-layout-margin').length,",
      "    editorTitleHeight: editorTitle?.getBoundingClientRect().height,",
      "    studioFillsEditor: !!editorContent && !!activeGroup && !!editorPart",
      "      && editorPart.clientWidth > 0 && editorPart.clientHeight > 0",
      "      && Math.abs(activeGroup.clientWidth - editorPart.clientWidth) <= 1",
      "      && Math.abs(editorContent.clientHeight - editorPart.clientHeight) <= 1,",
      "    hasTrustText: /trust the authors|信任这些文件的作者/i.test(text),",
      "    hasRestricted: /Restricted Mode|受限模式/i.test(text),",
      "    title: document.title,",
      "  };",
      "})()",
    ].join("\n");
    // 调试端口开放只代表页面已创建。轮询到主题和界面真正就绪，冷启动标记仍保留。
    const readyBy = Date.now() + 60000;
    do {
      const r = await send("Runtime.evaluate", { expression: probe, returnByValue: true });
      const exception = r.result?.exceptionDetails;
      if (exception) throw new Error(exception.exception?.description ?? exception.text);
      info = r.result?.result?.value ?? null;
      sawEditorTips ||= info?.editorTips === true;
      if (expectStudio && !workDir && info?.activeTab === "书房") info.welcomeReady = await welcomeReady();
      if (
        /novelpad-novelpad-themes/i.test(info?.workbenchClass ?? "") &&
        (!expectStudio || (studioIsHome(info) && studioFillsEditor(info) && info.menus.length >= 2)) &&
        (!legacyLocale || info.menuLabels.length >= 5) &&
        activationRecorded()
      ) break;
      await sleep(350);
    } while (Date.now() < readyBy && app.exitCode === null);

    const s = await send("Page.captureScreenshot", { format: "png" });
    if (s.result?.data) shot = Buffer.from(s.result.data, "base64");
  } catch (e) {
    log(`CDP 读取失败：${e.message}`);
  } finally {
    ws.close();
  }
}

const actualArgv = fs.existsSync(argvFile) ? fs.readFileSync(argvFile) : null;
const argvOk = legacyLocale ? actualArgv?.equals(legacyArgv) === true : /"locale"\s*:\s*"zh-cn"/.test(actualArgv?.toString() ?? "");
const lpExists = fs.existsSync(languagePacksFile);
let languagePackPathMatches = false;
let actualChinesePackPath;
if (legacyLocale && lpExists) {
  try {
    const configured = JSON.parse(fs.readFileSync(languagePacksFile, "utf8"));
    actualChinesePackPath = configured["zh-cn"]?.translations?.vscode;
    languagePackPathMatches = typeof actualChinesePackPath === "string" &&
      path.relative(installedChinesePackPath, actualChinesePackPath) === "" && fs.existsSync(actualChinesePackPath);
  } catch {
    // 语言包配置无法解析时，由回归判据报告失败。
  }
}
const clpExists = fs.existsSync(path.join(userData, "clp"));
const regeneratedBundles = legacyCachePath && fs.existsSync(legacyCachePath)
  ? fs.readdirSync(legacyCachePath).filter((name) => name.endsWith(".nls.json")).length
  : 0;
const activated = activationRecorded();
console.log("\n=== 运行时证据 ===");
console.log(JSON.stringify({ argvOk, lpExists, actualChinesePackPath, clpExists, regeneratedBundles, activated, ...info }, null, 2));

if (shot) {
  const shotPath = path.join(os.tmpdir(), legacyLocale ? "novelpad-legacy-locale.png" : "novelpad-first-run.png");
  fs.writeFileSync(shotPath, shot);
  log(`截图 ${shotPath}`);
}

/* ============================================================
 * 判定
 * ============================================================ */
const zh = (info?.menuLabels ?? []).filter((m) => /[\u4e00-\u9fa5]/.test(m));
const visibleMenus = info?.menus?.length ?? 0;
const menuLabels = info?.menuLabels ?? [];
const checks = [["窗口启动（主进程没崩）", !!page], ["扩展已激活", activated]];
const themeDirectory = path.join(appDir, "extensions", "novelpad", "themes");
const themeColors = ["paper", "ink"].flatMap((theme) => {
  const file = path.join(themeDirectory, `novelpad-${theme}-color-theme.json`);
  return fs.existsSync(file) ? [JSON.parse(fs.readFileSync(file, "utf8")).colors] : [];
});
const normalized = (color) => color?.trim().toLowerCase();
const finalTheme = themeColors.find((colors) => normalized(colors["editor.background"]) === normalized(info?.editorBg));
const startupColors = [
  [info?.splashBg, "editor.background"],
  [info?.initialTheme?.background, "editor.background"],
  [info?.initialTheme?.activityBar, "activityBar.background"],
  [info?.initialTheme?.statusBar, "statusBar.background"],
];
checks.push([
  "启动画面与首屏工作台均使用最终 NovelPad 配色",
  !!finalTheme && startupColors.every(([actual, key]) => actual && normalized(actual) === normalized(finalTheme[key])),
  startupColors.map(([actual]) => actual ?? "缺少首帧记录").join(" / "),
]);

if (expectLocale) {
  const editorLocale = expectLocale.toLowerCase() === "zh-cn" ? "zh-hans" : expectLocale.toLowerCase();
  checks.push(
    [legacyLocale ? "已有 argv.json 逐字节保留" : "argv.json 生成且 locale=zh-cn", argvOk],
    ["languagepacks.json 生成", lpExists],
    [
      `界面语言 = ${expectLocale}`,
      info?.lang?.toLowerCase() === editorLocale && zh.length >= 5 && zh.length === menuLabels.length &&
        ["文件", "编辑", "查看"].every((label) => menuLabels.some((menu) => menu.startsWith(label))),
      `lang=${info?.lang}  中文菜单 ${zh.length}/${(info?.menuLabels ?? []).length}`,
    ],
  );
  if (legacyLocale) {
    checks.push(
      ["旧语言包路径已修复为当前内置中文翻译", languagePackPathMatches, actualChinesePackPath],
      ["不完整缓存已重新生成中文翻译", regeneratedBundles >= 2, `${regeneratedBundles} 个翻译包`],
    );
  }
}

checks.push(
  ["工作区信任默认关闭（产物）", trust.off, trust.detail],
  ["无信任对话框", info?.hasTrustText === false],
  ["无受限模式横幅", info?.hasRestricted === false],
  ["主题生效（非默认深色）", /novelpad-novelpad-themes/i.test(info?.workbenchClass ?? ""), info?.editorBg ?? ""],
);
if (expectStudio) {
  checks.push(
    ["顶部菜单在首启动时可见", visibleMenus >= 2, `${visibleMenus} 项`],
    ["clp 缓存生成（真读了翻译）", clpExists],
    ["启动采样未出现通用编辑器快捷键或源码管理入口", info?.editorTips === false && !sawEditorTips],
    ["稿件菜单已加载", menuLabels.some((label) => label.startsWith("稿件"))],
    ["开发入口已移除", info?.hasDeveloperView === false && !menuLabels.some((label) => /^(运行|终端|Run|Terminal)(?:\s|[（(]|$)/i.test(label))],
    [workDir ? "书房是默认首页和侧栏第一项" : "书房首页可见新建和打开作品按钮且已绑定操作", studioIsHome(info)],
    ["书房占满编辑区且无标题栏", studioFillsEditor(info)],
  );
}

console.log("\n=== 判定 ===");
let bad = 0;
for (const [name, ok, detail] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) bad++;
}

log(`临时用户目录保留 ${userData}（排查用）`);
process.exit(bad ? 1 : 0);
