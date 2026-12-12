#!/usr/bin/env node
/**
 * 校验壳的「首启动默认值」三件事是否都落到了产物里。
 *
 *   node shell/scripts/verify-shell-defaults.mjs <解压后的应用根目录>
 *
 * 三件都只能靠「真跑一次」发现，静态看文件都正常：
 *
 *   1. 信任机制默认关闭
 *      静态：product.json/settings 里看不出默认值来自源码。
 *      症状：新用户打开作品先看到一个安全警告；不点「信任」扩展完全不激活
 *            ——主题、书房、侧栏都没有，git 也被禁用。
 *      判据：out/main.js 里 `getWorkspaceTrustEnabled` 的配置默认值是
 *            false（构建产物里是 `default:!1` 的压缩形式，改按语义探针）。
 *
 *   2. 主进程首选简体中文
 *      默认 argv.json 模板及实际传给 NLS 的语言都要检查。
 *
 *   3. NLS 读取前准备随包的简体中文翻译
 *      判据：out/main.js 按顺序调用语言包初始化和 NLS；模板文件
 *            resources/app/novelpad-languagepack.json 存在且路径可解析；
 *            语言包扩展目录在 extensions/ 下。
 *
 * 此脚本不依赖桌面会话。Windows CI 另外执行 verify-first-run.mjs 验证实际界面。
 */
import fs from "node:fs";
import path from "node:path";
import { hasChineseLocaleTemplate, hasProgramChineseDefault, workspaceTrustDefault } from "./lib/shell-defaults.mjs";

const appDir = process.argv[2];
if (!appDir) {
  console.error("用法：verify-shell-defaults.mjs <应用根目录>");
  process.exit(2);
}

const log = (s) => console.log(`[defaults] ${s}`);
let bad = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
  if (!ok) bad++;
};

/* ---------- 读产物 ---------- */
const outMain = path.join(appDir, "out", "main.js");
if (!fs.existsSync(outMain)) {
  console.error(`找不到 ${outMain}`);
  process.exit(2);
}
const main = fs.readFileSync(outMain, "utf8");
// 工作台那半在 out/vs/workbench/workbench.desktop.main.js
const wb = path.join(appDir, "out", "vs", "workbench", "workbench.desktop.main.js");
const wbSrc = fs.existsSync(wb) ? fs.readFileSync(wb, "utf8") : "";

/* ---------- 1. 信任机制默认关闭 ---------- */
const trust = workspaceTrustDefault(wbSrc);
check("工作区信任默认关闭", trust.off, trust.detail);

/* ---------- 2. argv.json 默认 locale ---------- */
// 这一行在不同层面有三种形态，判据必须全都认：
//   源码            '\t"locale": "zh-cn",'      （单引号字符串、字面 \t）
//   编译产物        "\t\"locale\": \"zh-cn\","  （双引号、真 tab、内层引号被转义）
//   argv.json 成品  "locale": "zh-cn"           （JSON 里就是普通键值）
//
// 第一版只认第三种，结果在真实产物上永远红——而它之前没被跑到，
// 所以这个漏洞一直没暴露，是判据自检（合成夹具用第二种形态）抓出来的。
check("argv.json 默认 locale = zh-cn", hasChineseLocaleTemplate(main), "out/main.js 的默认模板里没有 locale");
check("主进程默认语言 = zh-cn", hasProgramChineseDefault(main), "out/main.js 的 NLS 未采用程序的简体中文默认值");

/* ---------- 3. 平台级默认颜色主题 ---------- */
//
// 这条必须在产物里验，不能只在补丁层面验。补丁能 apply 不等于编译产物
// 真的改了——中间隔着 gulp 的 bundle 步骤。
//
// 判据按结构找，不按字符串位置找：
//   1) 找到 ThemeSettingDefaults 枚举所在区块
//   2) 在里面看 COLOR_THEME_DARK / LIGHT 的值
// 直接全文搜 'Default Dark Modern' 会误判——它可能出现在别处（比如
// COLOR_THEME_DARK_OLD 或注释里）。
const themeDefaultsBlock = /ThemeSettingDefaults\["COLOR_THEME_DARK"\]\s*=\s*"([^"]+)"[\s\S]{0,400}?ThemeSettingDefaults\["COLOR_THEME_LIGHT"\]\s*=\s*"([^"]+)"/.exec(wbSrc);
let themeOk = false;
let themeDetail = "找不到 ThemeSettingDefaults 的 DARK/LIGHT 定义";
if (themeDefaultsBlock) {
  const dark = themeDefaultsBlock[1];
  const light = themeDefaultsBlock[2];
  themeOk = dark.includes("NovelPad Ink") && light.includes("NovelPad Paper");
  themeDetail = `dark="${dark}" light="${light}"`;
}
check("平台默认主题是夜墨/宣纸（不是蓝色 Default）", themeOk, themeDetail);

/* ---------- 4. NLS 读取前准备内置语言包 ---------- */
const bootAt = main.search(/\bensureNovelPadLanguagePacksSync\s*\(\s*userDataPath\s*\)\s*;/);
const nlsAt = main.search(/\bnlsConfigurationPromise\s*=\s*getNLSConfiguration\s*\(/);
check(
  "中文语言包初始化已编入 out/main.js",
  bootAt >= 0 && main.includes("novelpad-languagepack.json"),
  "找不到内置语言包的初始化调用或模板引用",
);
check(
  "中文语言包在首次 NLS 读取前就绪",
  bootAt >= 0 && nlsAt > bootAt,
  bootAt < 0 ? "找不到内置语言包的初始化调用" : nlsAt < 0 ? "找不到首次 NLS 请求" : `languagePack@${bootAt} nls@${nlsAt}`,
);

const tpl = path.join(appDir, "novelpad-languagepack.json");
let tplOk = false;
let tplDetail = "模板文件不存在";
if (fs.existsSync(tpl)) {
  try {
    const j = JSON.parse(fs.readFileSync(tpl, "utf8"));
    const locales = Object.keys(j);
    const translations = j["zh-cn"]?.translations ?? {};
    const paths = Object.values(translations);

    // 路径必须都能解析（相对 app 根）
    const missing = paths.filter((p) => !fs.existsSync(path.join(appDir, String(p))));

    // 模板里必须是相对路径：写绝对路径的话，用户把软件装到别的盘就全失效，
    // 而且不报错、只是界面静默变英文。这条最容易漏，因为在开发机上永远正常。
    const absolute = paths.filter((p) => path.posix.isAbsolute(String(p)) || path.win32.isAbsolute(String(p)));

    // 条数下限：1.85.0 的语言包是 88 条（vscode 主体 + 87 个内置扩展）。
    // 少于 80 说明解压不完整或版本对不上——缺哪条，对应那部分界面就会
    // 回退英文，而不会报任何错。
    const MIN = 80;
    const hasMain = typeof translations.vscode === "string";

    tplOk = hasMain && paths.length >= MIN && missing.length === 0 && absolute.length === 0;
    tplDetail =
      `${locales.join(",")} / ${paths.length} 条（需 ≥${MIN}）/ 主程序翻译 ${hasMain ? "存在" : "缺失"} / 缺 ${missing.length} / 绝对路径 ${absolute.length}`;
    if (absolute.length) tplDetail += `  例：${absolute[0]}`;
  } catch (e) {
    tplDetail = `模板不是合法 JSON：${e.message}`;
  }
}
check("languagepack 模板完整（相对路径、条数足够）", tplOk, tplDetail);

// 扩展目录：目录名必须是 manifest.name（写成 <publisher>.<name> 会静默失效）
const extBase = path.join(appDir, "extensions");
let extOk = false;
let extDetail = "extensions/ 下没有语言包目录";
if (fs.existsSync(extBase)) {
  const cands = fs.readdirSync(extBase).filter((d) => /language-pack/.test(d));
  for (const d of cands) {
    const pkg = path.join(extBase, d, "package.json");
    if (!fs.existsSync(pkg)) continue;
    try {
      const p = JSON.parse(fs.readFileSync(pkg, "utf8"));
      const hasZh = (p.contributes?.localizations ?? []).some((l) => l.languageId === "zh-cn");
      // 目录名必须等于 manifest.name
      if (hasZh && p.name === d) {
        extOk = true;
        extDetail = `${d} ${p.version}`;
      } else if (hasZh) {
        extDetail = `目录名 ${d} 与 manifest.name ${p.name} 不一致（会静默不生效）`;
      }
    } catch (e) {
      extDetail = `${d}: package.json 解析失败 ${e.message}`;
    }
  }
}
check("语言包扩展已内置", extOk, extDetail);

/* ---------- 汇总 ---------- */
console.log("");
if (bad) {
  console.error(`壳默认值检查失败 ${bad} 项。`);
  console.error("这些问题在界面上都只表现为「好像没做」，没有任何报错。");
  process.exit(1);
}
log("全部通过（信任关闭 / 默认中文 / 语言包内置）");
