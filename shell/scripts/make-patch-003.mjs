/**
 * 从 VS Code 上游源码生成 NovelPad 的桌面壳默认值补丁。
 *
 * 主进程在创建窗口前选定界面语言。用户未指定语言时使用简体中文。
 * 语言包登记和损坏的中文缓存需要在上游读取 NLS 之前修复。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

const TAG = "1.85.0";
const RAW = `https://raw.githubusercontent.com/microsoft/vscode/${TAG}`;
const OUT = process.argv[2] ?? "shell/patches/003-shell-defaults.patch";

const BOOTSTRAP_FN = [
  "function getNovelPadLocale(argvConfig) {",
  "\tconst locale = getUserDefinedLocale(argvConfig)?.trim();",
  "\treturn !locale || locale === 'zh' ? 'zh-cn' : processZhLocale(locale);",
  "}",
  "",
  "function readNovelPadJsonObject(file) {",
  "\ttry {",
  "\t\tconst value = JSON.parse(fs.readFileSync(file, 'utf8'));",
  "\t\treturn value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;",
  "\t} catch (error) {",
  "\t\tif (error instanceof SyntaxError || error.code === 'ENOENT' || error.code === 'EISDIR') {",
  "\t\t\treturn undefined;",
  "\t\t}",
  "\t\tthrow error;",
  "\t}",
  "}",
  "",
  "function hasNovelPadTranslations(actual, expected) {",
  "\tconst normalize = value => process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);",
  "\treturn Object.entries(expected).every(([id, file]) => typeof actual?.[id] === 'string' && typeof file === 'string' && normalize(actual[id]) === normalize(file));",
  "}",
  "",
  "function getNovelPadChinesePackIdentity(bundled, previous) {",
  "\t// 同一路径覆盖安装后，需要换到新版翻译的缓存。保留其他扩展的顺序和标识。",
  "\tconst byId = new Map();",
  "\tfor (const extension of Array.isArray(previous?.extensions) ? previous.extensions : []) {",
  "\t\tconst id = extension?.extensionIdentifier?.id;",
  "\t\tif (typeof id === 'string' && typeof extension.version === 'string') {",
  "\t\t\tbyId.set(id.toLowerCase(), extension);",
  "\t\t}",
  "\t}",
  "\tfor (const extension of bundled.extensions) {",
  "\t\tbyId.set(extension.extensionIdentifier.id.toLowerCase(), extension);",
  "\t}",
  "\tif (byId.size === bundled.extensions.length) {",
  "\t\treturn { extensions: bundled.extensions, hash: bundled.hash };",
  "\t}",
  "\t// 与上游 LanguagePacksCache.updateHash 一致，避免每次启动都重建混合缓存。",
  "\tconst extensions = [...byId.values()];",
  "\tconst hash = require('crypto').createHash('md5');",
  "\tfor (const { extensionIdentifier, version } of extensions) {",
  "\t\thash.update(extensionIdentifier.uuid || extensionIdentifier.id).update(version);",
  "\t}",
  "\treturn { extensions, hash: hash.digest('hex') };",
  "}",
  "",
  "function repairNovelPadChineseCacheSync(userDataPath, pack) {",
  "\tif (!product.commit) {",
  "\t\treturn;",
  "\t}",
  "\tconst cacheRoot = path.join(userDataPath, 'clp', pack.hash + '.zh-cn');",
  "\tconst core = path.join(cacheRoot, product.commit);",
  "\tif (!fs.existsSync(core)) {",
  "\t\treturn;",
  "\t}",
  "\tconst config = readNovelPadJsonObject(path.join(cacheRoot, 'tcf.json'));",
  "\tconst complete = ['vs!code!electron-main!main.nls.json', 'vs!workbench!workbench.desktop.main.nls.json']",
  "\t\t.every(name => Object.keys(readNovelPadJsonObject(path.join(core, name)) ?? {}).length > 0);",
  "\tif (!config || Object.keys(config).length !== Object.keys(pack.translations).length || !hasNovelPadTranslations(config, pack.translations) || !complete) {",
  "\t\t// 让上游重建这个语言包的缓存，不动其他语言或用户配置。",
  "\t\tfs.writeFileSync(path.join(cacheRoot, 'corrupted.info'), '');",
  "\t}",
  "}",
  "",
  "function ensureNovelPadLanguagePacksSync(userDataPath) {",
  "\ttry {",
  "\t\tconst appRoot = path.join(__dirname, '..');",
  "\t\tconst bundled = readNovelPadJsonObject(path.join(appRoot, 'novelpad-languagepack.json'))?.['zh-cn'];",
  "\t\tif (!/^[a-f0-9]{32}$/i.test(bundled?.hash) || !Array.isArray(bundled.extensions) || !bundled.translations?.vscode || !fs.existsSync(path.join(appRoot, bundled.translations.vscode))) {",
  "\t\t\treturn;",
  "\t\t}",
  "\t\tconst translations = Object.fromEntries(Object.entries(bundled.translations).map(([id, file]) => [id, path.join(appRoot, file)]));",
  "\t\tconst file = path.join(userDataPath, 'languagepacks.json');",
  "\t\tconst packs = readNovelPadJsonObject(file) ?? {};",
  "\t\tlet pack = packs['zh-cn'];",
  "\t\tconst identity = getNovelPadChinesePackIdentity(bundled, pack);",
  "\t\tif (pack?.hash !== identity.hash || !hasNovelPadTranslations(pack.translations, translations)) {",
  "\t\t\tpack = { ...bundled, ...identity, translations: { ...pack?.translations, ...translations } };",
  "\t\t\tpacks['zh-cn'] = pack;",
  "\t\t\tfs.mkdirSync(userDataPath, { recursive: true });",
  "\t\t\tconst temporary = file + '.' + process.pid + '.tmp';",
  "\t\t\ttry {",
  "\t\t\t\tfs.writeFileSync(temporary, JSON.stringify(packs));",
  "\t\t\t\tfs.renameSync(temporary, file);",
  "\t\t\t} finally {",
  "\t\t\t\tfs.rmSync(temporary, { force: true });",
  "\t\t\t}",
  "\t\t}",
  "\t\trepairNovelPadChineseCacheSync(userDataPath, pack);",
  "\t} catch (error) {",
  "\t\tconsole.warn('[novelpad] Unable to prepare bundled Chinese translations:', error);",
  "\t}",
  "}",
  "",
].join("\n");

/** 唯一命中一次，否则直接失败 */
function replaceOnce(text, find, replace, label) {
  const n = text.split(find).length - 1;
  if (n !== 1) throw new Error(`${label}: 锚点命中 ${n} 次，应为 1`);
  const out = text.replace(find, replace);
  if (out === text) throw new Error(`${label}: 内容没变化，锚点写错了`);
  return out;
}

const targets = [
  {
    file: "src/main.js",
    edits: [
      {
        // argv.json 模板：加 locale。
        // 注意这是**字符串数组元素**（源码 '\\t"locale": "zh-cn",'），
        // 写成裸对象属性会让主进程 SyntaxError（实测过，弹窗「A JavaScript
        // error occurred in the main process」，窗口永不出现）。
        find: "\t\t\t'{',\n",
        insert:
          "\t\t\t'{',\n" +
          "\t\t\t'\t// 默认使用简体中文。可在这里指定其他界面语言。',\n" +
          "\t\t\t'\t\"locale\": \"zh-cn\",',\n" +
          "\t\t\t'',\n",
        label: "argv 模板加 locale",
      },
      {
        // 将语言选择和修复逻辑放到上游 NLS 初始化附近。
        find: "let nlsConfigurationPromise = undefined;\n",
        insert: "let nlsConfigurationPromise = undefined;\n\n" + BOOTSTRAP_FN,
        label: "插入 bootstrap 函数",
      },
      {
        find: "const locale = getUserDefinedLocale(argvConfig);\nif (locale) {\n" +
          "\tconst { getNLSConfiguration } = require('./vs/base/node/languagePacks');\n" +
          "\tnlsConfigurationPromise = getNLSConfiguration(product.commit, userDataPath, metaDataFile, locale, osLocale);\n}\n",
        replace:
          "const locale = getNovelPadLocale(argvConfig);\n" +
          "if (locale === 'zh-cn') {\n\tensureNovelPadLanguagePacksSync(userDataPath);\n}\n" +
          "const { getNLSConfiguration } = require('./vs/base/node/languagePacks');\n" +
          "nlsConfigurationPromise = getNLSConfiguration(product.commit, userDataPath, metaDataFile, locale, osLocale);\n",
        label: "主进程选择默认语言并准备内置翻译",
      },
    ],
  },
  {
    file: "src/vs/workbench/services/themes/common/workbenchThemeService.ts",
    edits: [
      {
        // NovelPad 的主题名（必须与 themes/*.json 里的 name 逐字一致）。
        //
        // 为什么改这里而不是靠扩展运行时写设置：
        //   `ThemeSettingDefaults` 是**平台级默认值**，三个配置项都引用它：
        //     colorThemeSettingSchema.default          = isWeb ? LIGHT : DARK
        //     preferredDarkThemeSettingSchema.default  = DARK
        //     preferredLightThemeSettingSchema.default = LIGHT
        //   改这两个常量 = 编译期就生效，不依赖扩展激活、不写用户设置、
        //   也不需要 `--disable-workspace-trust` 之类的绕过。
        //
        // 配置默认值决定最终主题，后续几个补丁负责在读取主题文件前取到
        // 相同的启动配色，以及在平台层默认跟随系统。
        find: "\tCOLOR_THEME_DARK = 'Default Dark Modern',\n\tCOLOR_THEME_LIGHT = 'Default Light Modern',",
        replace: [
          "\t// NovelPad：把平台级默认颜色主题换成自有主题。",
          "\t// 三个配置项（workbench.colorTheme / preferredDarkColorTheme /",
          "\t// preferredLightColorTheme）都引用这两个常量，改这里即可整体生效。",
          "\t// 上游原值：'Default Dark Modern' / 'Default Light Modern'（蓝色主题）。",
          "\tCOLOR_THEME_DARK = '夜墨 · NovelPad Ink',",
          "\tCOLOR_THEME_LIGHT = '宣纸 · NovelPad Paper',",
        ].join("\n"),
        label: "默认颜色主题换成 NovelPad",
      },
      {
        find: "import { IconContribution, IconDefinition } from 'vs/platform/theme/common/iconRegistry';",
        replace: "import { IconContribution, IconDefinition } from 'vs/platform/theme/common/iconRegistry';\nimport { novelpadStartupColors } from 'vs/platform/theme/common/novelpadStartupColors';",
        label: "引入构建期生成的启动配色",
      },
      {
        find: [
          "export const COLOR_THEME_DARK_INITIAL_COLORS = {",
          "\t'activityBar.background': '#181818',",
          "\t'statusBar.background': '#181818',",
          "\t'statusBar.noFolderBackground': '#1f1f1f',",
          "};",
          "",
          "export const COLOR_THEME_LIGHT_INITIAL_COLORS = {",
          "\t'activityBar.background': '#f8f8f8',",
          "\t'statusBar.background': '#f8f8f8',",
          "\t'statusBar.noFolderBackground': '#f8f8f8'",
          "};",
        ].join("\n"),
        replace: [
          "export const COLOR_THEME_DARK_INITIAL_COLORS = novelpadStartupColors.ink;",
          "export const COLOR_THEME_LIGHT_INITIAL_COLORS = novelpadStartupColors.paper;",
        ].join("\n"),
        label: "异步读取主题前使用完整的 NovelPad 配色",
      },
    ],
  },
  {
    file: "src/vs/workbench/services/themes/common/themeConfiguration.ts",
    edits: [{
      find: "\tdefault: false\n};\n\nconst colorCustomizationsSchema",
      replace: "\tdefault: true\n};\n\nconst colorCustomizationsSchema",
      label: "平台默认跟随系统深浅色",
    }],
  },
  {
    file: "src/vs/workbench/services/themes/browser/workbenchThemeService.ts",
    edits: [
      {
        find: "\t\tconst defaultColorMap = colorThemeSetting === ThemeSettingDefaults.COLOR_THEME_LIGHT ? COLOR_THEME_LIGHT_INITIAL_COLORS : colorThemeSetting === ThemeSettingDefaults.COLOR_THEME_DARK ? COLOR_THEME_DARK_INITIAL_COLORS : undefined;",
        replace: [
          "\t\tconst schemeChanged = preferredColorScheme !== this.storageService.get(PERSISTED_OS_COLOR_SCHEME, PERSISTED_OS_COLOR_SCHEME_SCOPE);",
          "\t\tconst startupSetting = schemeChanged && preferredColorScheme === ColorScheme.LIGHT ? configurationService.getValue(ThemeSettings.PREFERRED_LIGHT_THEME)",
          "\t\t\t: schemeChanged && preferredColorScheme === ColorScheme.DARK ? configurationService.getValue(ThemeSettings.PREFERRED_DARK_THEME) : colorThemeSetting;",
          "\t\tconst startupScheme = startupSetting === ThemeSettingDefaults.COLOR_THEME_LIGHT ? ColorScheme.LIGHT",
          "\t\t\t: startupSetting === ThemeSettingDefaults.COLOR_THEME_DARK ? ColorScheme.DARK : undefined;",
          "\t\tconst defaultColorMap = startupScheme === ColorScheme.LIGHT ? COLOR_THEME_LIGHT_INITIAL_COLORS : startupScheme === ColorScheme.DARK ? COLOR_THEME_DARK_INITIAL_COLORS : undefined;",
        ].join("\n"),
        label: "首次启动和系统切色时按实际选中的默认主题取色",
      },
      {
        find: [
          "\t\tif (preferredColorScheme && themeData?.type !== preferredColorScheme && this.storageService.get(PERSISTED_OS_COLOR_SCHEME, PERSISTED_OS_COLOR_SCHEME_SCOPE) !== preferredColorScheme) {",
          "\t\t\tthemeData = ColorThemeData.createUnloadedThemeForThemeType(preferredColorScheme, undefined);",
          "\t\t}",
        ].join("\n"),
        replace: [
          "\t\tif (preferredColorScheme && schemeChanged && themeData?.type !== preferredColorScheme) {",
          "\t\t\tthemeData = ColorThemeData.createUnloadedThemeForThemeType(preferredColorScheme, startupScheme === preferredColorScheme ? defaultColorMap : undefined);",
          "\t\t}",
          "\t\tif (!themeData && startupScheme) {",
          "\t\t\tthemeData = ColorThemeData.createUnloadedThemeForThemeType(startupScheme, defaultColorMap);",
          "\t\t}",
        ].join("\n"),
        label: "首屏立即应用宣纸或夜墨的配色",
      },
      {
        find: "\t\t\t\tif (preferredColorScheme && this.currentColorTheme.type !== preferredColorScheme) {\n\t\t\t\t\treturn this.applyPreferredColorTheme(preferredColorScheme);\n\t\t\t\t}",
        replace: [
          "\t\t\t\tif (preferredColorScheme) {",
          "\t\t\t\t\t// The placeholder may already have the right light/dark type. Load the actual theme too.",
          "\t\t\t\t\tconst preferredTheme = await this.applyPreferredColorTheme(preferredColorScheme);",
          "\t\t\t\t\tif (preferredTheme) {",
          "\t\t\t\t\t\treturn preferredTheme;",
          "\t\t\t\t\t}",
          "\t\t\t\t}",
        ].join("\n"),
        label: "临时主题已是正确深浅色时仍加载真实主题",
      },
      {
        find: "\t\tif (this.configurationService.getValue(ThemeSettings.DETECT_COLOR_SCHEME)) {\n\t\t\treturn this.hostColorService.dark ? ColorScheme.DARK : ColorScheme.LIGHT;\n\t\t}",
        replace: [
          "\t\tconst detectScheme = this.configurationService.inspect<boolean>(ThemeSettings.DETECT_COLOR_SCHEME);",
          "\t\tif (detectScheme.value) {",
          "\t\t\tconst theme = this.settings.colorTheme;",
          "\t\t\tconst preferredDark = this.configurationService.getValue(ThemeSettings.PREFERRED_DARK_THEME);",
          "\t\t\tconst preferredLight = this.configurationService.getValue(ThemeSettings.PREFERRED_LIGHT_THEME);",
          "\t\t\t// An existing explicit theme takes precedence over implicit system tracking.",
          "\t\t\tif (detectScheme.userValue || detectScheme.workspaceValue || detectScheme.workspaceFolderValue || this.settings.isDefaultColorTheme() || theme === preferredDark || theme === preferredLight) {",
          "\t\t\t\treturn this.hostColorService.dark ? ColorScheme.DARK : ColorScheme.LIGHT;",
          "\t\t\t}",
          "\t\t}",
        ].join("\n"),
        label: "保留用户已选主题，显式启用跟随时仍跟随系统",
      },
      {
        find: "\t\tthis.applyTheme(themeData, undefined, true);",
        replace: [
          "\t\tthis.applyTheme(themeData, undefined, true);",
          "\t\tglobalThis.performance.mark('novelpad/initialWorkbenchTheme', { detail: {",
          "\t\t\tbackground: themeData.getColor('editor.background')?.toString(),",
          "\t\t\tactivityBar: themeData.getColor('activityBar.background')?.toString(),",
          "\t\t\tstatusBar: themeData.getColor('statusBar.background')?.toString(),",
          "\t\t} });",
        ].join("\n"),
        label: "记录首屏工作台配色供冷启动验收读取",
      },
    ],
  },
  {
    file: "src/vs/platform/theme/electron-main/themeMainService.ts",
    edits: [
      {
        find: "import { IPartsSplash } from 'vs/platform/theme/common/themeService';",
        replace: "import { IPartsSplash } from 'vs/platform/theme/common/themeService';\nimport { novelpadStartupColors } from 'vs/platform/theme/common/novelpadStartupColors';",
        label: "主进程引入生成的配色",
      },
      {
        find: "\t\tif (colorScheme.highContrast && this.configurationService.getValue('window.autoDetectHighContrast')) {",
        replace: "\t\tif (colorScheme.highContrast && this.configurationService.getValue<boolean>('window.autoDetectHighContrast') !== false) {",
        label: "原生首屏继续优先使用系统高对比度",
      },
      {
        find: "\t\tlet background = this.stateService.getItem<string | null>(THEME_BG_STORAGE_KEY, null);",
        replace: "\t\tlet background = this.getWindowSplash()?.colorInfo.background ?? this.stateService.getItem<string | null>(THEME_BG_STORAGE_KEY, null);",
        label: "原生窗口创建时应用启动配色",
      },
      {
        find: "\t\treturn this.stateService.getItem<IPartsSplash>(THEME_WINDOW_SPLASH);",
        replace: [
          "\t\tconst saved = this.stateService.getItem<IPartsSplash>(THEME_WINDOW_SPLASH);",
          "\t\tconst scheme = this.getColorScheme();",
          "\t\tif (scheme.highContrast && this.configurationService.getValue<boolean>('window.autoDetectHighContrast') !== false) {",
          "\t\t\treturn saved;",
          "\t\t}",
          "\t\tconst theme = this.configurationService.getValue<string>('workbench.colorTheme');",
          "\t\tconst detect = this.configurationService.getValue<boolean>('window.autoDetectColorScheme');",
          "\t\tconst paper = '宣纸 · NovelPad Paper';",
          "\t\tconst ink = '夜墨 · NovelPad Ink';",
          "\t\tconst followSystem = detect === true || (detect === undefined && (!theme || theme === paper || theme === ink));",
          "\t\tconst light = followSystem ? !scheme.dark : theme === paper;",
          "\t\tconst baseTheme = light ? 'vs' : 'vs-dark';",
          "\t\tif (saved && (!followSystem || saved.baseTheme === baseTheme)) {",
          "\t\t\treturn saved;",
          "\t\t}",
          "\t\tconst colors = light ? novelpadStartupColors.paper : novelpadStartupColors.ink;",
          "\t\treturn {",
          "\t\t\tbaseTheme, zoomLevel: saved?.zoomLevel, layoutInfo: undefined,",
          "\t\t\tcolorInfo: {",
          "\t\t\t\tbackground: colors['editor.background'],",
          "\t\t\t\teditorBackground: colors['editor.background'],",
          "\t\t\t\tforeground: colors.foreground,",
          "\t\t\t\ttitleBarBackground: colors['titleBar.activeBackground'],",
          "\t\t\t\tactivityBarBackground: colors['activityBar.background'],",
          "\t\t\t\tsideBarBackground: colors['sideBar.background'],",
          "\t\t\t\tstatusBarBackground: colors['statusBar.background'],",
          "\t\t\t\tstatusBarNoFolderBackground: colors['statusBar.noFolderBackground'],",
          "\t\t\t\twindowBorder: undefined,",
          "\t\t\t},",
          "\t\t};",
        ].join("\n"),
        label: "冷启动无缓存时用 NovelPad 启动画面",
      },
    ],
  },
  {
    file: "src/vs/code/electron-sandbox/workbench/workbench.js",
    edits: [{
      find: "\t\tperformance.mark('code/didShowPartsSplash');",
      replace: "\t\tperformance.mark('code/didShowPartsSplash', { detail: { background: shellBackground } });",
      label: "记录桌面启动画面的实际背景色",
    }],
  },
  {
    file: "src/vs/workbench/contrib/workspace/browser/workspace.contribution.ts",
    edits: [
      {
        find: "\t\t\t\tdefault: true,\n\t\t\t\tdescription: localize('workspace.trust.description'",
        replace: [
          "\t\t\t\t// NovelPad：默认关闭「工作区信任」。",
          "\t\t\t\t//",
          "\t\t\t\t// 作者的稿件是 Markdown，不是可执行代码，问「我是否信任这些",
          "\t\t\t\t// 文件的作者」对写作软件没有意义。更糟的是在作者按下「信任」",
          "\t\t\t\t// 之前整个扩展都不激活——主题、书房、侧栏一概没有，内置 git",
          "\t\t\t\t// 扩展也被禁用（版本管理直接失效）。新用户第一眼看到的会是",
          "\t\t\t\t// 一个安全警告，而不是书房。",
          "\t\t\t\t//",
          "\t\t\t\t// 只改壳的默认值：装到标准 VS Code 里的同一份扩展不受影响。",
          "\t\t\t\tdefault: false,",
          "\t\t\t\tdescription: localize('workspace.trust.description'",
        ].join("\n"),
        label: "信任默认关闭",
      },
    ],
  },
];

/* ---------- 逐文件生成 diff ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "np-patch-"));
const chunks = [];

for (const t of targets) {
  const res = await fetch(`${RAW}/${t.file}`);
  if (!res.ok) throw new Error(`下载失败 ${t.file}: ${res.status}`);
  const original = await res.text();
  let updated = original;
  for (const e of t.edits) {
    updated = replaceOnce(updated, e.find, e.insert ?? e.replace, `${t.file} / ${e.label}`);
  }

  const dir = path.join(tmp, t.file.replace(/\//g, "__"));
  const a = path.join(dir, "a");
  const b = path.join(dir, "b");
  fs.mkdirSync(a, { recursive: true });
  fs.mkdirSync(b, { recursive: true });
  const base = path.basename(t.file);
  fs.writeFileSync(path.join(a, base), original, "utf8");
  fs.writeFileSync(path.join(b, base), updated, "utf8");

  let diff;
  try {
    diff = execFileSync("git", ["diff", "--no-index", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", a, b], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    diff = e.stdout ?? "";
    if (!diff) throw e;
  }

  const rel = diff
    .replace(/^diff --git .*$/m, `diff --git a/${t.file} b/${t.file}`)
    .replace(/^--- .*$/m, `--- a/${t.file}`)
    .replace(/^\+\+\+ .*$/m, `+++ b/${t.file}`);
  if (!rel.includes(`a/${t.file}`)) throw new Error(`${t.file}: 生成的 diff 路径不对`);

  // 只去掉尾部换行，不能用 trimEnd()：
  // git diff 的上下文行以单个空格开头，如果 hunk 最后一行恰好是空行
  // （内容就是 " "），trimEnd 会把它变成空字符串——hunk 声明的行数
  // 与实际内容不符，git apply 报 "corrupt patch"。
  // 这个坑很隐蔽：只有 hunk 尾部正好是空行时才触发。
  // Git 支持 hunk 内的空上下文写作空行，避免把它当成补丁文件的行尾空格。
  const patch = t.file === "src/main.js" ? rel.replace(/^ $(?=\n[^\n])/gm, "") : rel;
  chunks.push(patch.replace(/\n+$/, ""));
  const delta = updated.split("\n").length - original.split("\n").length;
  console.log(`OK  ${t.file}  (${delta >= 0 ? "+" : ""}${delta} 行)`);
}

fs.writeFileSync(OUT, chunks.join("\n") + "\n", "utf8");
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n写入 ${OUT}`);
