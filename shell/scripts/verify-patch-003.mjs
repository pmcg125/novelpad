#!/usr/bin/env node
/**
 * 在临时目录里真跑一遍 `git apply`，验证 003 补丁能落地且改对了。
 *
 * 为什么不能只靠 `git apply --numstat`：那只解析 hunk 头，不校验上下文
 * 是否真的匹配。上下文对不上时 CI 才会炸，而那时已经烧掉半小时构建。
 *
 * 除了「能 apply」，还要检查三处改动的**语义**是否对：
 *   1. argv 模板里新增的是字符串数组元素（写成裸对象属性会让主进程
 *      SyntaxError，弹窗「A JavaScript error occurred in the main process」）
 *   2. 主进程先确定默认语言，再在读取 NLS 之前准备内置翻译
 *   3. 信任开关改成 false，而「空窗口默认可信」那条 default: true 必须保留
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { hasProgramChineseDefault } from "./lib/shell-defaults.mjs";

const TAG = "1.85.0";
const RAW = `https://raw.githubusercontent.com/microsoft/vscode/${TAG}`;
const PATCH = "shell/patches/003-shell-defaults.patch";
// CI 已检出上游并应用补丁。用 Git 的 HEAD 读取原始文件，不能读取工作树：
// 工作树此时已有补丁，再次应用会失败。独立运行时保留原来的下载方式。
const upstream = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
const files = [
  "src/main.js",
  "src/vs/workbench/services/themes/common/workbenchThemeService.ts",
  "src/vs/workbench/contrib/workspace/browser/workspace.contribution.ts",
  "src/vs/workbench/services/themes/common/themeConfiguration.ts",
  "src/vs/workbench/services/themes/browser/workbenchThemeService.ts",
  "src/vs/platform/theme/electron-main/themeMainService.ts",
  "src/vs/code/electron-sandbox/workbench/workbench.js",
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "np-apply-"));

for (const f of files) {
  let contents;
  if (upstream) {
    contents = execFileSync("git", ["-C", upstream, "show", `HEAD:${f}`], { stdio: ["ignore", "pipe", "pipe"] });
  } else {
    const r = await fetch(`${RAW}/${f}`);
    if (!r.ok) throw new Error(`下载失败 ${f}: ${r.status}`);
    contents = Buffer.from(await r.arrayBuffer());
  }
  const dest = path.join(root, f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, contents);
}

execFileSync("git", ["init", "-q"], { cwd: root, stdio: "pipe" });
execFileSync("git", ["add", "-A"], { cwd: root, stdio: "pipe" });

const patchAbs = path.resolve(PATCH);
try {
  execFileSync("git", ["apply", "--check", patchAbs], { cwd: root, stdio: "pipe" });
  console.log("OK   git apply --check 通过");
  execFileSync("git", ["apply", patchAbs], { cwd: root, stdio: "pipe" });
  console.log("OK   git apply 落地成功");
} catch (e) {
  console.error("FAIL", (e.stderr ?? "").toString().slice(0, 1200));
  process.exit(1);
}

const main = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
const ws = fs.readFileSync(path.join(root, files[2]), "utf8");
const themeSrc = fs.readFileSync(path.join(root, files[1]), "utf8");
const themeConfig = fs.readFileSync(path.join(root, files[3]), "utf8");
const themeWorkbench = fs.readFileSync(path.join(root, files[4]), "utf8");
const themeMain = fs.readFileSync(path.join(root, files[5]), "utf8");
const splash = fs.readFileSync(path.join(root, files[6]), "utf8");

/* ---------- 语义检查 ---------- */
const localeAt = main.indexOf("const locale = getNovelPadLocale(argvConfig);");
const packAt = main.indexOf("ensureNovelPadLanguagePacksSync(userDataPath);");
const nlsAt = main.indexOf("nlsConfigurationPromise = getNLSConfiguration(");
const checks = [
  ["主进程有简体中文默认值", hasProgramChineseDefault(main)],
  ["准备语言包早于读取 NLS", localeAt >= 0 && localeAt < packAt && packAt < nlsAt],
  ["只在主进程调用一次语言包准备", main.split("ensureNovelPadLanguagePacksSync(userDataPath);").length === 2],
  // 3. 信任
  ["信任机制默认关闭", /\[WORKSPACE_TRUST_ENABLED\][\s\S]{0,900}?default: false,/.test(ws)],
  ["「空窗口默认可信」未被误改", (ws.match(/default:\s*true,/g) ?? []).length === 1],
  // 4. 平台级默认颜色主题
  //
  // 这是「第一默认主题」的唯一正确落点：ThemeSettingDefaults 被三个配置项
  // 引用（colorTheme / preferredDark / preferredLight），改这两个常量
  // 等于从平台默认值层面就换成自有主题，不依赖扩展运行时写设置。
  ["默认深色主题换成夜墨", /COLOR_THEME_DARK = '夜墨 · NovelPad Ink',/.test(themeSrc)],
  ["默认浅色主题换成宣纸", /COLOR_THEME_LIGHT = '宣纸 · NovelPad Paper',/.test(themeSrc)],
  // 反例：这两个值不能再作为「默认」出现。注意不能整文件搜——文件里还有
  // COLOR_THEME_DARK_OLD = 'Default Dark+' 等历史常量，那些必须保留。
  // 只检查这两个具体的常量定义行是否还指向蓝色主题。
  ["默认深色不再是 Default Dark Modern", !/COLOR_THEME_DARK = 'Default Dark Modern'/.test(themeSrc)],
  ["默认浅色不再是 Default Light Modern", !/COLOR_THEME_LIGHT = 'Default Light Modern'/.test(themeSrc)],
  // 历史常量原样保留（别为了「去蓝色」把上游的兼容值也删了）
  ["历史常量 COLOR_THEME_DARK_OLD 保留", /COLOR_THEME_DARK_OLD = 'Default Dark\+'/.test(themeSrc)],
  // HC 主题必须原样保留：高对比度是可达性功能，不能拿产品视觉主张覆盖
  ["高对比度主题未被改动", /COLOR_THEME_HC_DARK = 'Default High Contrast',/.test(themeSrc) && /COLOR_THEME_HC_LIGHT = 'Default High Contrast Light',/.test(themeSrc)],
  ["自动跟随系统深浅色由壳默认启用", /const detectColorSchemeSettingSchema[\s\S]*?\n\s*default: true\s*\n};/.test(themeConfig.split("const colorCustomizationsSchema")[0])],
  ["工作台初始配色来自构建生成的主题", /COLOR_THEME_DARK_INITIAL_COLORS = novelpadStartupColors\.ink;/.test(themeSrc) && /COLOR_THEME_LIGHT_INITIAL_COLORS = novelpadStartupColors\.paper;/.test(themeSrc)],
  ["工作台初始配色在扫描扩展前应用", themeWorkbench.includes("createUnloadedThemeForThemeType(startupScheme, defaultColorMap)") && themeWorkbench.indexOf("novelpad/initialWorkbenchTheme") < themeWorkbench.indexOf("extensionService.whenInstalledExtensionsRegistered()") && themeWorkbench.includes("novelpad/initialWorkbenchTheme")],
  ["原生窗口背景与启动画面共用配色", themeMain.includes("this.getWindowSplash()?.colorInfo.background") && themeMain.includes("light ? novelpadStartupColors.paper : novelpadStartupColors.ink") && splash.includes("detail: { background: shellBackground }")],
];
let bad = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}`);
  if (!ok) bad++;
}

/* ---------- 语法自检 ---------- */
try {
  execFileSync(process.execPath, ["--check", path.join(root, "src/main.js")], { stdio: "pipe" });
  console.log("OK   main.js 语法可解析（node --check）");
} catch (e) {
  console.error("FAIL main.js 语法坏了\n", (e.stderr ?? "").toString().slice(0, 1200));
  bad++;
}

/* ---------- 端到端：抽出 argv 模板数组并求值 ---------- */
const start = main.indexOf("const defaultArgvConfigContent = [");
if (start < 0) {
  console.error("FAIL 找不到 argv 模板数组");
  bad++;
} else {
  const endMark = "\n\t\t];";
  let end = main.indexOf(endMark, start);
  if (end < 0) end = main.indexOf("\n    ];", start);
  const snippet = main.slice(start, end + endMark.length);
  const tmpFile = path.join(root, "argv-tpl.cjs");
  fs.writeFileSync(tmpFile, `${snippet}\nmodule.exports = defaultArgvConfigContent;\n`, "utf8");
  try {
    const arr = JSON.parse(execFileSync(process.execPath, ["-e", `process.stdout.write(JSON.stringify(require(${JSON.stringify(tmpFile)})))`], { encoding: "utf8" }));
    const text = arr.join("\n");
    // 上游用 stripComments 解析，允许注释与尾逗号
    const parsed = JSON.parse(
      text
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/([\[{,]\s*)\/\/[^\n]*/g, "$1")
        .replace(/,\s*([}\]])/g, "$1"),
    );
    const ok = parsed.locale === "zh-cn";
    console.log(`${ok ? "OK  " : "FAIL"} 生成的 argv.json 里 locale = ${JSON.stringify(parsed.locale)}`);
    if (!ok) bad++;
  } catch (e) {
    console.error(`FAIL argv 模板求值失败：${e.message}`);
    bad++;
  }
}

/* ---------- 执行主进程语言选择及语言包修复 ---------- */
try {
  const app = path.join(root, "locale-fixture");
  const user = path.join(app, "profile");
  const filename = path.join(user, "languagepacks.json");
  const builtin = { extensionIdentifier: { id: "ms-ceintl.vscode-language-pack-zh-hans" }, version: "1.85.0" };
  const hash = createHash("md5").update(builtin.extensionIdentifier.id).update(builtin.version).digest("hex");
  const relative = "extensions/zh/translation.json";
  const current = path.join(app, relative);
  fs.mkdirSync(path.dirname(current), { recursive: true });
  fs.writeFileSync(current, "{}");
  const writeTemplate = (hash, extension) => fs.writeFileSync(path.join(app, "novelpad-languagepack.json"), JSON.stringify({
    "zh-cn": { hash, extensions: [extension], translations: { vscode: relative } },
  }));
  writeTemplate(hash, builtin);

  const args = {};
  const upstreamFn = (name) => main.match(new RegExp(`^function ${name}\\([^)]*\\) \\{[\\s\\S]*?^\\}`, "m"))?.[0];
  const helpers = main.slice(main.indexOf("function getNovelPadLocale("), main.indexOf("const resolved = app.getPreferredSystemLanguages"));
  const startup = main.slice(localeAt, main.indexOf("const { getNLSConfiguration }", packAt));
  const runtime = vm.runInNewContext(`${upstreamFn("processZhLocale")}\n${upstreamFn("getUserDefinedLocale")}\n${helpers}\n
    function prepare(userDataPath, argvConfig = {}) { ${startup} }
    ({ getNovelPadLocale, ensureNovelPadLanguagePacksSync, prepare });`, {
    require: createRequire(import.meta.url),
    args, fs, path, process, product: { commit: "fixture" }, __dirname: path.join(app, "out"), console,
  });
  const assert = (label, ok) => {
    console.log(`${ok ? "OK  " : "FAIL"} ${label}`);
    if (!ok) bad++;
  };

  assert("缺少 locale 或 locale 为空白时默认简体中文", runtime.getNovelPadLocale({}) === "zh-cn" && runtime.getNovelPadLocale({ locale: " " }) === "zh-cn");
  assert("简体中文别名归一，保留显式语言", runtime.getNovelPadLocale({ locale: "zh-Hans" }) === "zh-cn" && runtime.getNovelPadLocale({ locale: "en" }) === "en");
  args.locale = "en";
  assert("命令行显式指定的语言优先", runtime.getNovelPadLocale({ locale: "zh-cn" }) === "en");

  runtime.ensureNovelPadLanguagePacksSync(user);
  const read = () => JSON.parse(fs.readFileSync(filename, "utf8"));
  assert("无语言包清单时使用当前安装包路径", read()["zh-cn"].translations.vscode === current);
  fs.writeFileSync(filename, "broken JSON");
  runtime.ensureNovelPadLanguagePacksSync(user);
  assert("损坏的语言包清单可重建", read()["zh-cn"].translations.vscode === current);

  const french = { hash: "f".repeat(32), translations: {} };
  const stale = { "zh-cn": { hash, translations: { vscode: path.join(root, "old-app", "translation.json") } }, fr: french };
  fs.writeFileSync(filename, JSON.stringify(stale));
  const cache = path.join(user, "clp", `${hash}.zh-cn`);
  const core = path.join(cache, "fixture");
  const marker = path.join(cache, "corrupted.info");
  fs.mkdirSync(core, { recursive: true });
  runtime.ensureNovelPadLanguagePacksSync(user);
  const updated = read();
  assert("旧包路径校正为当前安装路径并保留其他语言", updated["zh-cn"].translations.vscode === current && JSON.stringify(updated.fr) === JSON.stringify(french));
  assert("不完整的中文缓存交给上游重建", fs.existsSync(marker));

  fs.rmSync(marker);
  fs.writeFileSync(path.join(cache, "tcf.json"), JSON.stringify(updated["zh-cn"].translations));
  for (const name of ["vs!code!electron-main!main.nls.json", "vs!workbench!workbench.desktop.main.nls.json"]) {
    fs.writeFileSync(path.join(core, name), '{"module":["中文"]}');
  }
  runtime.ensureNovelPadLanguagePacksSync(user);
  assert("已验证的中文缓存继续复用", !fs.existsSync(marker));

  // 同路径覆盖安装，原缓存、翻译路径和原哈希都合法，只有语言包版本发生变化。
  const upgrade = { ...builtin, version: "1.85.1" };
  const nextHash = createHash("md5").update(upgrade.extensionIdentifier.id).update(upgrade.version).digest("hex");
  writeTemplate(nextHash, upgrade);
  const original = fs.readFileSync(filename);
  runtime.prepare(user);
  delete args.locale;
  runtime.prepare(user, { locale: "en" });
  assert("显式英文跳过中文清单升级", fs.readFileSync(filename).equals(original));
  runtime.prepare(user);
  const upgraded = read()["zh-cn"];
  assert("同路径升级中文包时切换缓存键", upgraded.hash === nextHash && upgraded.extensions[0].version === upgrade.version);
  assert("升级不改写旧版缓存", !fs.existsSync(marker) && fs.existsSync(core));

  const other = { extensionIdentifier: { id: "test.extra", uuid: "fixture-uuid" }, version: "2.0.0" };
  const extraPath = path.join(user, "extra.json");
  fs.writeFileSync(extraPath, "{}");
  fs.writeFileSync(filename, JSON.stringify({
    ...updated,
    "zh-cn": { ...updated["zh-cn"], extensions: [other, builtin], translations: { vscode: current, "test.extra": extraPath } },
  }));
  runtime.prepare(user);
  const combined = read()["zh-cn"];
  const expectedHash = createHash("md5").update(other.extensionIdentifier.uuid).update(other.version)
    .update(upgrade.extensionIdentifier.id).update(upgrade.version).digest("hex");
  assert("多扩展按上游顺序和标识更新中文缓存键", combined.hash === expectedHash &&
    JSON.stringify(combined.extensions) === JSON.stringify([other, upgrade]));
  assert("中文包升级保留第三方翻译和其他语言", combined.translations["test.extra"] === extraPath &&
    JSON.stringify(read().fr) === JSON.stringify(french));
  const stable = JSON.stringify(read(), null, 2);
  fs.writeFileSync(filename, stable);
  runtime.prepare(user);
  assert("同版本再次启动不会改写混合语言包清单", fs.readFileSync(filename, "utf8") === stable);
} catch (error) {
  console.error("FAIL 主进程语言探针", error);
  bad++;
}

fs.rmSync(root, { recursive: true, force: true });
if (bad) {
  console.error(`\n补丁验证失败 ${bad} 项`);
  process.exit(1);
}
console.log("\n全部通过");
