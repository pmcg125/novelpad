/**
 * 书房（docs/PLAN-UI.md §6）：替代 VS Code 的 Welcome 页。
 *
 * 为什么要它：作者打开软件的第一眼不该是「最近打开的文件夹」和一排
 * 快捷键说明，那是在教他用 IDE。他要看到的是「写到哪里了、今天写了多少、
 * 有哪些线索还没收」。
 *
 * 两条硬约束：
 *   1. 空白窗口启动时打开书房。用户也可以从侧栏再次进入书房。
 *      回到文本编辑器时关闭书房。
 *   2. **零依赖、自绘 SVG**。与 graph.ts 同一范式，深浅主题靠 vscode 变量
 *      自动适配，装到标准 VS Code 里也不破相。
 */
import * as vscode from "vscode";
import fs from "node:fs";
import path from "node:path";
import { groupByDay, loadIndex, isNovelPadProject, loadConfig } from "@novelpad/core";
import type { ProjectStore } from "../store";
import type { RagIndexStatus } from "../rag/manager";
import {
  type ChapterPosition,
  draftChapters,
  nextChapterPosition,
  overdueForeshadows,
  progress,
  todayDelta,
  weekCurve,
} from "./studio-rules.js";

const PANEL_TITLE = "书房";
/** 记忆最近打开过的作品，最多 6 个 */
const RECENT_KEY = "novelpad.recentProjects";
const RECENT_MAX = 6;
const QUICK_START_KEY = "novelpad.studio.quickStartOpen";
const POSITION_WRITE_DELAY_MS = 500;

let pendingPosition: { context: vscode.ExtensionContext; root: string; chapter: string; state: vscode.Memento; key: string; position: ChapterPosition } | undefined;
let positionWriteTimer: NodeJS.Timeout | undefined;

function recentChapterKey(root: string): string {
  return `novelpad.recentChapter:${root}`;
}

function chapterPositionKey(root: string, relativePath: string): string {
  return `novelpad.bodyPosition:${JSON.stringify([root, relativePath])}`;
}

function chapterForEditor(store: ProjectStore, editor: vscode.TextEditor | undefined) {
  const uri = editor?.document.uri;
  if (uri?.scheme !== "novelpad-body") return;
  return store.project?.chapters.find((chapter) => samePath(chapter.path, uri.fsPath));
}

export function recordStudioChapter(context: vscode.ExtensionContext, store: ProjectStore, editor = vscode.window.activeTextEditor): void {
  const root = store.root?.fsPath;
  const chapter = chapterForEditor(store, editor);
  if (!root || !chapter) return;
  const key = recentChapterKey(root);
  const shelf = readRecent(context);
  const old = shelf.find(r => samePath(r.path, root));
  if (store.project && (!old || old.path !== shelf[0]?.path || old.chapterPath !== chapter.relativePath || old.chapter !== chapter.frontmatter.title)) {
    const current = { ...old, title: store.project.config.title, path: root, exists: true,
      chapter: chapter.frontmatter.title, chapterPath: chapter.relativePath,
      position: readStudioPosition(context.workspaceState, chapterPositionKey(root, chapter.relativePath)) };
    void writeRecent(context, [current, ...shelf.filter(r => !samePath(r.path, root))].slice(0, RECENT_MAX));
  }
  if (context.workspaceState.get(key) !== chapter.relativePath) {
    void context.workspaceState.update(key, chapter.relativePath);
  }
}

function readStudioPosition(state: vscode.Memento, key: string): ChapterPosition | undefined {
  return pendingPosition?.key === key ? pendingPosition.position : state.get<ChapterPosition>(key);
}

export function rememberStudioPosition(context: vscode.ExtensionContext, store: ProjectStore, editor: vscode.TextEditor, scrolled = false): void {
  if (editor !== vscode.window.activeTextEditor) return;
  const root = store.root?.fsPath;
  const chapter = chapterForEditor(store, editor);
  if (!root || !chapter) return;

  const key = chapterPositionKey(root, chapter.relativePath);
  const state = context.workspaceState;
  const previous = readStudioPosition(state, key);
  const position = nextChapterPosition(previous, editor.selection.active, editor.visibleRanges, scrolled);
  if (!position) return;

  if (pendingPosition && pendingPosition.key !== key) void flushStudioPosition();
  if (positionWriteTimer) clearTimeout(positionWriteTimer);
  pendingPosition = { context, root, chapter: chapter.relativePath, state: context.workspaceState, key, position };
  positionWriteTimer = setTimeout(() => void flushStudioPosition(), POSITION_WRITE_DELAY_MS);
}

export async function flushStudioPosition(): Promise<void> {
  if (positionWriteTimer) clearTimeout(positionWriteTimer);
  positionWriteTimer = undefined;
  const pending = pendingPosition;
  pendingPosition = undefined;
  if (!pending) return;
  try {
    const list = readRecent(pending.context);
    const book = list.find(r => samePath(r.path, pending.root) && r.chapterPath === pending.chapter);
    if (book) book.position = pending.position;
    await Promise.all([pending.state.update(pending.key, pending.position), book && writeRecent(pending.context, list)]);
    if (panel) refreshStudio();
  } catch (error) {
    console.warn("NovelPad 保存续写位置失败", error);
  }
}

let panel: vscode.WebviewPanel | undefined;
let currentStore: ProjectStore | undefined;
let currentContext: vscode.ExtensionContext | undefined;

/* ============================================================
 * 生命周期
 * ============================================================ */

/**
 * 启动时调用：没有可见编辑器才开书房。
 *
 * 延迟 700ms 是必要的——`onStartupFinished` 触发时，被恢复的编辑器
 * 有时还没挂到 tabGroups 上。立刻判断会误以为「空窗口」，于是作者的
 * 正文旁边莫名其妙多出一个书房标签。
 */
export function maybeOpenStudio(context: vscode.ExtensionContext, store: ProjectStore): void {
  currentStore = store;
  currentContext = context;
  // 设置项是 novelpad.openStudioOnStartup（不是 globalState 里的键）。
  // 之前读 globalState 意味着作者在设置里关掉它毫无作用。
  if (!vscode.workspace.getConfiguration("novelpad").get<boolean>("openStudioOnStartup", true)) return;

  if (store.project) void vscode.commands.executeCommand("novelpad.studioHome.focus", { preserveFocus: true });
  setTimeout(() => {
    if (!hasVisibleEditor()) openStudio(context, store);
  }, 700);
}

/** 命令入口：作者想看就看，不管有没有编辑器 */
export function openStudio(context: vscode.ExtensionContext, store: ProjectStore): void {
  currentStore = store;
  currentContext = context;

  if (panel) {
    panel.reveal(vscode.ViewColumn.One, false);
    void pushAll(context, store);
    return;
  }

  panel = vscode.window.createWebviewPanel("novelpad.studio", PANEL_TITLE, vscode.ViewColumn.One, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [],
  });
  panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "assets", "book.svg");
  panel.webview.html = shell(panel.webview);
  panel.webview.onDidReceiveMessage((msg) => void onMessage(context, store, msg));
  panel.onDidDispose(() => {
    panel = undefined;
  });

  void pushAll(context, store);
}

export function closeStudio(): void {
  panel?.dispose();
}

export function isStudioOpen(): boolean {
  return panel !== undefined;
}

/** 刷新（作品数据变化时） */
export function refreshStudio(): void {
  if (panel && currentContext && currentStore) void pushAll(currentContext, currentStore);
}

function hasVisibleEditor(): boolean {
  // 只看「真的打开了文件」的组：输出 / 调试 / 问题面板不算
  return vscode.window.tabGroups.all.some((g) =>
    g.tabs.some((t) => t.input instanceof vscode.TabInputText || t.input instanceof vscode.TabInputCustom),
  );
}

/* ============================================================
 * 数据
 * ============================================================ */

interface StudioData {
  title: string;
  hasProject: boolean;
  guideOpen?: boolean;
  rag?: RagIndexStatus;
  author?: string;
  chapters: { title: string; order: number; words: number; status: string; target?: number; volume?: string }[];
  totalWords: number;
  todayWords: number;
  /** 今日进度（在服务端算好，webview 只负责画） */
  todayDone: boolean;
  todayRatio: number;
  todayRemaining: number;
  week: { day: string; delta: number }[];
  overdue: { id: string; note?: string; due: number; chapter: string }[];
  /** 还没定稿的章节，服务端已按顺序排好 */
  drafts: { title: string; order: number; words: number; volume?: string; status: string; target?: number }[];
  recent: Book[];
  hasVersion: boolean;
  /** 今日目标，来自设置 */
  dailyTarget: number;
  resume?: { title: string; path: string; volume?: string; recent: boolean; words: number; target?: number; hasPosition: boolean };
}

async function collect(context: vscode.ExtensionContext, store: ProjectStore): Promise<StudioData> {
  const cfg = vscode.workspace.getConfiguration("novelpad");
  const dailyTarget = Math.max(100, cfg.get<number>("studio.dailyTarget", 2000));
  const recent = readRecent(context);

  const root = store.root?.fsPath;
  const project = store.project;
  if (!root || !project) {
    return {
      title: "",
      hasProject: false,
      chapters: [],
      totalWords: 0,
      todayWords: 0,
      todayDone: false,
      todayRatio: 0,
      todayRemaining: dailyTarget,
      week: [],
      overdue: [],
      drafts: [],
      recent,
      hasVersion: false,
      dailyTarget,
    };
  }

  const chapters = project.chapters.map((c) => ({
    title: c.frontmatter.title,
    order: c.frontmatter.order,
    words: c.wordCount,
    status: c.frontmatter.status ?? "draft",
    target: c.frontmatter.targetWords,
    volume: c.frontmatter.volume,
  }));
  const totalWords = chapters.reduce((s, c) => s + c.words, 0);
  const book = recent.find(r => samePath(r.path, root));
  const lastPath = context.workspaceState.get<string>(recentChapterKey(root)) ?? book?.chapterPath;
  const last = project.chapters.find((c) => c.relativePath === lastPath);
  const resume = last ?? project.chapters.find((c) => c.frontmatter.status !== "final");

  /* ---- 今日字数 / 近七天曲线：都从存档的 delta 算 ---- */
  let today = 0;
  let week: StudioData["week"] = [];
  let hasVersion = false;
  try {
    const idx = loadIndex(root);
    hasVersion = idx.snapshots.length > 0;
    if (hasVersion) {
      const groups = groupByDay(idx.snapshots).map((g) => ({ day: g.day, delta: g.delta }));
      // 今日字数必须是「今天这一天存过的 delta 之和」，不能用
      // session.startWords：那个值记的是「这次打开软件时」的字数，
      // 作者昨天开着没关，今天看到的就会是 0。
      today = todayDelta(groups);
      // 曲线必须补齐空白天，否则「昨天没写」会变成两点直连。
      week = weekCurve(groups);
    }
  } catch {
    /* 没有版本库（还没存过档）是常态，不是错误 */
  }

  const p = progress(today, dailyTarget);

  /* ---- 伏笔：due 已过且没被任何一章 resolves ---- */
  const overdue = overdueForeshadows(project).map((f) => ({
    id: f.id,
    note: f.note,
    due: f.due,
    chapter: f.plantedIn,
  }));

  const drafts = draftChapters(project.chapters).map((c) => ({
    title: c.title,
    order: c.order,
    words: c.words,
    volume: c.volume,
    status: c.status,
    target: c.target,
  }));

  // 把当前作品顶到最近列表最前，下次启动时它就在第一张卡上
  const merged = [
    { ...book, title: project.config.title, path: root, exists: true, chapter: last?.frontmatter.title,
      chapterPath: last?.relativePath, position: last && (readStudioPosition(context.workspaceState, chapterPositionKey(root, last.relativePath))
        ?? (book?.chapterPath === last.relativePath ? book.position : undefined)) },
    ...recent.filter((r) => samePath(r.path, root) === false),
  ].slice(0, RECENT_MAX);

  return {
    title: project.config.title,
    resume: resume && {
      title: resume.frontmatter.title,
      path: resume.relativePath,
      volume: resume.frontmatter.volume,
      recent: !!last,
      words: resume.wordCount,
      target: resume.frontmatter.targetWords,
      hasPosition: Boolean(merged[0].position),
    },
    hasProject: true,
    guideOpen: context.globalState.get(QUICK_START_KEY, true),
    rag: await vscode.commands.executeCommand<RagIndexStatus>("novelpad.rag.status"),
    author: project.config.author,
    chapters,
    totalWords,
    todayWords: today,
    todayDone: p.done,
    todayRatio: p.ratio,
    todayRemaining: p.remaining,
    week,
    overdue,
    drafts,
    recent: merged,
    hasVersion,
    dailyTarget,
  };
}

async function pushAll(context: vscode.ExtensionContext, store: ProjectStore): Promise<void> {
  const target = panel;
  if (!target) return;
  const root = store.root?.toString();
  const data = await collect(context, store);
  if (panel !== target || store.root?.toString() !== root) return;
  // 每打开一次书房就把最近作品记下来。存绝对路径是为了能真的打开它，
  // 所以同时存 exists——盘符变了/文件夹被挪走时要如实标出来，不能点了没反应。
  if (root) await writeRecent(context, data.recent);
  for (const book of data.recent) book.cover = readCover(book);
  if (panel === target && store.root?.toString() === root) void target.webview.postMessage({ type: "data", data, dark: isDark() });
}

interface Book {
  path: string; title: string; exists: boolean; cover?: string; coverPath?: string;
  chapter?: string; chapterPath?: string; position?: ChapterPosition;
}

function readCover(book: Book): string | undefined {
  const file = book.coverPath ?? path.join(book.path, ".novelpad", "cover.jpg");
  const kind = /\.(png|jpe?g|webp)$/i.exec(file)?.[1].toLowerCase();
  if (!kind) return;
  try {
    const st = fs.lstatSync(file);
    if (st.isFile() && st.size <= 2 * 1024 * 1024) return "data:image/" + (kind === "jpg" ? "jpeg" : kind) + ";base64," + fs.readFileSync(file).toString("base64");
  } catch { /* 无封面时使用书名生成书脊 */ }
}

function readRecent(context: vscode.ExtensionContext): Book[] {
  return context.globalState.get<Book[]>(RECENT_KEY, []).map((r) => ({
    ...r, exists: dirExists(r.path) && isNovelPadProject(r.path),
    position: pendingPosition && samePath(r.path, pendingPosition.root) && r.chapterPath === pendingPosition.chapter
      ? pendingPosition.position : r.position,
  }));
}

async function writeRecent(context: vscode.ExtensionContext, list: StudioData["recent"]): Promise<void> {
  await context.globalState.update(
    RECENT_KEY,
    list.map(({ title, path, chapter, chapterPath, position, coverPath }) => ({ title, path, chapter, chapterPath, position, coverPath })),
  );
}

function dirExists(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function samePath(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
}

function isDark(): boolean {
  const k = vscode.window.activeColorTheme.kind;
  return k === vscode.ColorThemeKind.Dark || k === vscode.ColorThemeKind.HighContrast;
}

/* ============================================================
 * 消息
 * ============================================================ */

async function onMessage(
  context: vscode.ExtensionContext,
  store: ProjectStore,
  msg: { type: string; [k: string]: unknown },
): Promise<void> {
  switch (msg.type) {
    case "close":
      closeStudio();
      return;

    case "ready":
      await pushAll(context, store);
      return;

    case "newProject":
      await vscode.commands.executeCommand("novelpad.initProject");
      await pushAll(context, store);
      return;

    case "newChapter":
      await vscode.commands.executeCommand("novelpad.newChapter");
      await pushAll(context, store);
      return;

    case "openChapter": {
      const order = Number(msg.order);
      const ch = store.project?.chapters.find((c) => typeof msg.path === "string" ? c.relativePath === msg.path : c.frontmatter.order === order);
      if (!ch) return;
      await vscode.commands.executeCommand("novelpad.openChapter", ch);
      return;
    }

    case "resumeChapter": {
      const root = store.root?.fsPath;
      const chapter = store.project?.chapters.find((item) => item.relativePath === msg.path);
      if (!root || !chapter) return;
      const saved = readStudioPosition(context.workspaceState, chapterPositionKey(root, chapter.relativePath)) ??
        readRecent(context).find(r => samePath(r.path, root) && r.chapterPath === chapter.relativePath)?.position;
      await vscode.commands.executeCommand("novelpad.openChapter", chapter);
      const editor = vscode.window.activeTextEditor;
      if (!saved || !editor || store.root?.fsPath !== root || chapterForEditor(store, editor)?.relativePath !== chapter.relativePath) return;

      // 文件可以在应用关闭期间被修改。让文档把旧行、列限制在新的文档范围内。
      const caret = editor.document.validatePosition(new vscode.Position(saved.line, saved.character));
      editor.selection = new vscode.Selection(caret, caret);
      if (saved.topLine !== undefined && saved.topLine <= caret.line) {
        const top = new vscode.Position(saved.topLine, 0);
        editor.revealRange(new vscode.Range(top, top), vscode.TextEditorRevealType.AtTop);
      } else {
        editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }
      return;
    }

    case "cover": {
      const current = store.root?.fsPath;
      if (!current) return;
      const file = (await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: "选择封面",
        filters: { "封面图片（不超过 2 MB）": ["png", "jpg", "jpeg", "webp"] } }))?.[0];
      if (!file || current !== store.root?.fsPath) return;
      const list = readRecent(context);
      const book = list.find(r => samePath(r.path, current));
      if (!book) return;
      book.coverPath = file.fsPath;
      if (!readCover(book)) return void vscode.window.showWarningMessage("请使用不超过 2 MB 的 PNG、JPEG 或 WebP 图片。");
      await writeRecent(context, list);
      await pushAll(context, store);
      return;
    }
    case "recover":
      await vscode.commands.executeCommand("novelpad.recoverDraft");
      return;
    case "openRecent":
    case "openFolder": {
      await flushStudioPosition();
      const list = readRecent(context);
      const old = msg.type === "openRecent" ? list.find(r => r.path === msg.path) : undefined;
      if (msg.type === "openRecent" && !old) return;
      let location = old?.exists ? vscode.Uri.file(old.path) : undefined;
      if (!location) {
        location = (await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true,
          title: old ? "重新定位《" + old.title + "》" : "选择包含章节的作品文件夹", openLabel: old ? "确认新位置" : "打开作品" }))?.[0];
        if (!location) return;
        if (!isNovelPadProject(location.fsPath)) return void vscode.window.showWarningMessage("这里没有找到作品。请选择包含章节目录或作品配置的文件夹。");
        if (old) {
          const title = loadConfig(location.fsPath).title;
          if (old.title !== title && await vscode.window.showWarningMessage("找到的作品名为《" + title + "》，要更新这条书架记录吗？", {modal:true}, "更新位置") !== "更新位置") return;
          const previous = list.find(r => samePath(r.path, location!.fsPath));
          await writeRecent(context, [{ ...old, ...previous, path: location.fsPath, title },
            ...list.filter(r => r !== old && r !== previous)]);
        }
      }
      if (store.root && samePath(store.root.fsPath, location.fsPath)) return;
      await vscode.commands.executeCommand("vscode.openFolder", location, { forceNewWindow: false });
      return;
    }

    case "quickStart":
      if (typeof msg.open === "boolean") await context.globalState.update(QUICK_START_KEY, msg.open);
      return;

    case "newCharacter":
      if (store.project) await vscode.commands.executeCommand("novelpad.newCharacter");
      return;

    case "exportDocx":
      if (store.project) await vscode.commands.executeCommand("novelpad.exportDocx");
      return;

    case "configureIndex":
      if (store.project) await vscode.commands.executeCommand("novelpad.rag.setApiKey");
      await pushAll(context, store);
      return;

    case "downloadIndexModel":
      if (store.project) await vscode.commands.executeCommand("novelpad.localModels.embedding");
      await pushAll(context, store);
      return;

    case "localModels":
      await vscode.commands.executeCommand("novelpad.localModels.manage");
      return;

    case "rebuildIndex": {
      const target = panel;
      try {
        if (store.project) await vscode.commands.executeCommand("novelpad.rag.rebuild");
        await pushAll(context, store);
      } finally {
        if (panel === target) void target?.webview.postMessage({ type: "indexActionDone" });
      }
      return;
    }

    case "timeline":
      if (store.root) await vscode.commands.executeCommand("novelpad.timeline");
      return;

    case "graph":
      if (store.root) await vscode.commands.executeCommand("novelpad.graph.open");
      return;

    case "host":
      await vscode.commands.executeCommand("novelpad.host.status");
      return;

    case "stats":
      if (store.root) await vscode.commands.executeCommand("novelpad.stats");
      return;

    case "settings":
      await vscode.commands.executeCommand("workbench.action.openSettings", "novelpad");
      return;
  }
}

/* ============================================================
 * 视图
 * ============================================================ */

function shell(wv: vscode.Webview): string {
  const csp = `default-src 'none'; style-src ${wv.cspSource} 'unsafe-inline'; script-src ${wv.cspSource} 'unsafe-inline'; img-src ${wv.cspSource} data:;`;
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
:root {
  --bg: var(--vscode-editor-background);
  --panel: var(--vscode-sideBar-background);
  --fg: var(--vscode-foreground);
  --muted: var(--vscode-descriptionForeground);
  --faint: var(--vscode-disabledForeground);
  --border: var(--vscode-panel-border);
  --accent: var(--vscode-textLink-foreground);
  --input: var(--vscode-input-background);
  --hover: var(--vscode-list-hoverBackground);
  --add: var(--vscode-gitDecoration-addedResourceForeground, #3C8C5A);
  --warn: var(--vscode-editorWarning-foreground, #B7791F);
  /* 正文用楷体：书房是「翻开一本书」的第一页，不是控制台 */
  --serif: "LXGW WenKai Screen", "LXGW WenKai", "Kaiti SC", "STKaiti", serif;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: var(--vscode-font-family);
  font-size: 13px; color: var(--fg); background: var(--bg);
  height: 100vh; overflow: auto;
}
.sheet { max-width: 1120px; margin: 0 auto; padding: clamp(28px, 5vw, 56px) clamp(22px, 5vw, 64px) 56px; }

/* ---------- 页头 ---------- */
.top { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px 24px; margin-bottom: 24px; }
.top-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.top h1 { font-family: var(--serif); font-size: 30px; font-weight: 600; letter-spacing: .02em; line-height: 1.3; overflow-wrap: anywhere; }
.top .meta { font-size: 12px; color: var(--muted); margin-top: 6px; }

.resume {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: 14px 24px; padding: clamp(16px, 3vw, 24px); margin-bottom: 28px;
  border: 1px solid var(--border); border-inline-start: 3px solid var(--accent);
  border-radius: 6px; background: var(--panel);
}
.resume h2 { font-family: var(--serif); font-size: 22px; line-height: 1.35; overflow-wrap: anywhere; }
.resume .meta { color: var(--muted); font-size: 12px; line-height: 1.5; margin-top: 6px; }
.resume .btn.primary { font-size: 13px; padding: 10px 18px; }
.resume .acts { margin-top: 0; }

.sheet:has(.welcome) { max-width: 930px; padding-top: clamp(18px, 4vh, 42px); }
.welcome-close { display: flex; justify-content: flex-end; }
.welcome {
  display: grid; grid-template-columns: minmax(300px, 1fr) 1.08fr;
  align-items: center; gap: 4%; padding: clamp(30px, 8vh, 96px) 0 42px;
}
.welcome:last-child { min-height: 65vh; }
.welcome h1 { font: 600 clamp(32px, 4.5vw, 46px)/1.35 var(--serif); letter-spacing: .06em; }
.welcome p { color: var(--muted); font-size: 14px; line-height: 1.9; margin: 14px 0 26px; }
.welcome .btn { padding: 10px 19px; font-size: 14px; }
.welcome .acts { gap: 12px; }
.landscape { display: block; width: 100%; color: var(--accent); }
.index-card, .quick-start {
  padding: 16px 18px; border: 1px solid var(--border); border-radius: 6px;
}
.index-card p, .quick-start p { color: var(--muted); line-height: 1.55; margin-top: 6px; }
.index-card {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: 10px 16px; margin-bottom: 14px;
}
.index-card h2 { font-size: 15px; font-weight: 600; }
.index-card .index-status { color: var(--fg); margin-top: 4px; }
.quick-start { margin-bottom: 28px; }
.quick-start summary { cursor: pointer; width: fit-content; font-weight: 600; }
.guide-steps {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 12px 20px; margin-top: 12px; list-style: none;
}
.guide-steps b { display: block; font-weight: 600; }
.guide-steps .btn { margin-top: 8px; }

/* ---------- 上半：进度环 + 本周曲线 ---------- */
.duo { display: grid; grid-template-columns: 220px 1fr; gap: 28px; margin-bottom: 36px; align-items: start; }
.ring { text-align: center; }
.ring svg { display: block; margin: 0 auto; }
.ring .cap { font-size: 11.5px; color: var(--muted); margin-top: 10px; letter-spacing: .04em; }
.ring .cap b { color: var(--fg); font-variant-numeric: tabular-nums; }
/* 深色下水墨字在近黑底上偏细，补一点字重 */
body.dark .top h1 { font-weight: 650; }
.ring .big { font-size: 15px; color: var(--fg); }
.ring .big b { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; }

.curve .h { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.curve .h .t { font-size: 12px; color: var(--muted); letter-spacing: .06em; }
.curve .h .v { font-size: 12px; color: var(--muted); }
.curve .h .v b { color: var(--add); font-variant-numeric: tabular-nums; }
.curve svg { width: 100%; height: 118px; display: block; }
.curve .none { font-size: 12px; color: var(--faint); padding: 40px 0; text-align: center; }

/* ---------- 分区 ---------- */
.sec { margin-bottom: 34px; }
.sec > .h { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; }
.sec > .h .t { font-size: 12px; color: var(--muted); letter-spacing: .1em; text-transform: uppercase; }
.sec > .h .c { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.sec > .h .more { margin-left: auto; font-size: 11.5px; color: var(--muted); cursor: pointer; background: none; border: 0; font-family: inherit; }
.sec > .h .more:hover { color: var(--accent); }

/* ---------- 最近作品卡 ---------- */
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(224px,100%), 1fr)); gap: 12px; }
#shelf .acts { margin: 0 0 20px; }
#shelf-toggle[aria-expanded=true] { color:var(--accent); }
.card .n,.card .p { display:block; }
.card {
  display: flex; gap: 12px; align-items: center; text-align: left;
  padding: 12px 14px; border: 1px solid var(--border); border-radius: 6px;
  background: var(--input); cursor: pointer; font-family: inherit; color: inherit;
  transition: border-color 120ms ease-out, transform 120ms ease-out;
}
.card:hover { border-color: var(--accent); transform: translateY(-1px); }
.card .cover {
  width: 54px; height: 76px; object-fit:cover; writing-mode:vertical-rl; flex: none; border-radius: 3px;
  display: grid; place-items: center;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  font-family: var(--serif); font-size: 16px; color: var(--accent); border-left:4px double var(--accent);
}
.card .n { font-size: 13px; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card .p { font-size: 12px; color: var(--muted); margin-top: 4px; overflow-wrap: anywhere; }
.card.gone .p { color: var(--warn); }
.card.gone .cover { color: var(--faint); border-color: var(--border); background: transparent; }

/* ---------- 章节 / 伏笔列表 ---------- */
.rows { border-top: 1px solid var(--border); }
.row {
  display: flex; align-items: center; gap: 12px;
  padding: 9px 4px; border-bottom: 1px solid color-mix(in srgb, var(--border) 55%, transparent);
  cursor: pointer; background: none; border-left: 0; border-right: 0; border-top: 0;
  width: 100%; text-align: left; font-family: inherit; color: inherit;
}
.row:hover { background: var(--hover); }
.row .idx { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; width: 26px; flex: none; }
.row .ttl { font-family: var(--serif); font-size: 14.5px; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row .vol { font-size: 11px; color: var(--muted); flex: none; }
.row .wc { font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; flex: none; }
.row .tag { font-size: 10.5px; padding: 1px 7px; border-radius: 9px; flex: none; }
.row .tag.draft { color: var(--muted); border: 1px solid var(--border); }
.row .tag.warn { color: var(--warn); border: 1px solid color-mix(in srgb, var(--warn) 40%, transparent); }
.row .note { font-size: 11.5px; color: var(--muted); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 伏笔的左侧竖线用警示色：它是「欠着读者的债」 */
.row.debt { position: relative; padding-left: 14px; }
.row.debt::before { content: ""; position: absolute; left: 0; top: 9px; bottom: 9px; width: 2px; border-radius: 2px; background: color-mix(in srgb, var(--warn) 65%, transparent); }

/* ---------- 底部动作 ---------- */
.acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.btn {
  font: inherit; font-size: 12.5px; padding: 7px 16px; border-radius: 5px;
  border: 1px solid var(--border); background: var(--input); color: var(--fg); cursor: pointer;
}
.btn:hover { border-color: var(--accent); }
.btn.primary { background: var(--vscode-button-background); border-color: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.btn.primary:hover { background: var(--vscode-button-hoverBackground); }
.btn.quiet { border-color: transparent; background: none; color: var(--muted); }
.btn.quiet:hover { color: var(--fg); }
.btn:disabled { cursor: default; opacity: .65; }
:is(button, summary):focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }

.index-card > div, .resume > div, .top > div { min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 620px) {
  .guide-steps { grid-template-columns: 1fr; }
  .top-actions .btn { padding: 6px 9px; }
  .row { flex-wrap: wrap; gap: 6px; }
  .row .vol { max-width: 35%; overflow-wrap: anywhere; }
  .row .ttl { min-width: 40%; white-space: normal; overflow-wrap: anywhere; }
  .duo { grid-template-columns: 1fr; }
  .welcome { grid-template-columns: 1fr; gap: 22px; padding-top: 8px; }
  .landscape { grid-row: 1; width: min(80%, 280px); max-height: 30vh; justify-self: center; }
  .welcome .btn { padding: 10px 14px; }
  .top h1 { font-size: 24px; }
}
</style></head>
<body>
<main class="sheet" id="root"></main>
<script>
const vscode = acquireVsCodeApi();
const $ = (s) => document.querySelector(s);
let DATA = null;
let indexPending = false;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const nf = (n) => (n ?? 0).toLocaleString("zh-CN");

/** 进度环：没有第三方图表库，就是两段圆弧。比例在服务端算好。 */
function ring(done, target, ratio, isDone) {
  const pct = ratio;
  const r = 56, c = 2 * Math.PI * r;
  const on = c * pct;
  const hot = isDone;
  return \`<svg width="140" height="140" viewBox="0 0 140 140">
    <circle cx="70" cy="70" r="\${r}" fill="none" stroke="var(--border)" stroke-width="7"/>
    <circle cx="70" cy="70" r="\${r}" fill="none"
      stroke="\${hot ? "var(--add)" : "var(--accent)"}" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="\${on} \${c - on}" transform="rotate(-90 70 70)"/>
    <text x="70" y="66" text-anchor="middle" fill="var(--fg)" font-size="26" font-weight="600"
      font-family="var(--vscode-font-family)" style="font-variant-numeric:tabular-nums">\${nf(done)}</text>
    <text x="70" y="86" text-anchor="middle" fill="var(--muted)" font-size="11">/ \${nf(target)} 字</text>
  </svg>\`;
}

/** 本周曲线：只画有数据的日子，缺的那天用 0 补齐 */
function curve(week) {
  if (!week.length) {
    return '<div class="none">还没有存档记录。今天写的字，明天这里会有曲线。</div>';
  }
  const W = 560, H = 118, pad = 8;
  const vals = week.map((d) => Math.max(0, d.delta));
  const max = Math.max(1, ...vals);
  const step = vals.length > 1 ? (W - pad * 2) / (vals.length - 1) : 0;
  const pts = vals.map((v, i) => {
    const x = pad + step * i;
    const y = H - pad - (v / max) * (H - pad * 2 - 16);
    return [x, y];
  });
  const line = pts.map(([x, y], i) => (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1)).join(" ");
  const area = line + \` L \${pts[pts.length - 1][0].toFixed(1)} \${H - pad} L \${pts[0][0].toFixed(1)} \${H - pad} Z\`;
  const dots = pts.map(([x, y]) => \`<circle cx="\${x.toFixed(1)}" cy="\${y.toFixed(1)}" r="2.5" fill="var(--accent)"/>\`).join("");
  const labels = week.map((d, i) => {
    const x = pad + step * i;
    const dt = new Date(d.day + "T00:00:00");
    const lab = (dt.getMonth() + 1) + "/" + dt.getDate();
    return \`<text x="\${x.toFixed(1)}" y="\${H - 1}" text-anchor="middle" fill="var(--faint)" font-size="9.5">\${lab}</text>\`;
  }).join("");
  return \`<svg viewBox="0 0 \${W} \${H}" preserveAspectRatio="none">
    <path d="\${area}" fill="color-mix(in srgb, var(--accent) 10%, transparent)"/>
    <path d="\${line}" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round"/>
    \${dots}\${labels}
  </svg>\`;
}

function indexCard(index) {
  if (!index || index.state === "no-project") return "";
  const busy = indexPending || index.state === "building";
  const setup = index.state === "unconfigured";
  const download = index.state === "needs-download";
  const local = Boolean(index.modelLabel);
  const status = busy ? "正在建立索引…" : setup ? "需要配置百炼 API Key"
    : download ? "等待下载向量模型" : index.state === "ready" ? "已索引 " + nf(index.chunks) + " 个片段" : "尚未建立";
  const button = busy ? "正在建立…" : setup ? "配置索引服务"
    : download ? "下载模型并建立索引" : index.state === "ready" ? "更新索引" : "建立索引";
  const action = setup ? "configureIndex" : "rebuildIndex";
  return \`<section class="index-card" aria-labelledby="rag-index-title">
    <div>
      <h2 id="rag-index-title">作品向量索引</h2>
      <p>查找本书的相关章节和设定。\${local ? "向量计算在本机运行。" : "建立时会将文本片段发送给百炼。"}</p>
      <p id="rag-index-status" class="index-status" role="status">\${status}\${local ? " · " + esc(index.modelLabel) : ""}</p>
    </div>
    <button class="btn" id="rag-index-action" data-a="\${action}" \${busy ? "disabled" : ""}>\${button}</button>
  </section>\`;
}

function render() {
  const d = DATA;
  if (!d) return;

  if (!d.hasProject) {
    renderWelcome(d);
    return;
  }

  const totalDelta = d.week.reduce((s, x) => s + (x.delta || 0), 0);

  $("#root").innerHTML = \`
    <div class="top">
      <div>
        <h1>《\${esc(d.title)}》</h1>
        <div class="meta">\${d.author ? esc(d.author) + " · " : ""}\${nf(d.totalWords)} 字 · \${d.chapters.length} 章</div>
      </div>
      <div class="top-actions">
        <button class="btn quiet" id="shelf-toggle" aria-expanded="false" aria-controls="shelf">书架</button>
        <button class="btn quiet" data-a="localModels">本地模型</button>
        \${d.hasVersion ? '<button class="btn quiet" data-a="timeline">看时间线</button>' : ""}
        <button class="btn quiet" data-a="close">关闭书房</button>
      </div>
    </div>

    <section id="shelf" hidden>
      <div class="acts">
        <button class="btn" data-a="newProject">新建作品</button>
        <button class="btn" data-a="openFolder">打开已有作品</button>
        <button class="btn" data-a="cover">更换本书封面</button>
      </div>
      \${shelf(d.recent)}
    </section>
    \${d.resume ? \`<section class="resume" aria-labelledby="resume-title">
      <div>
        <h2 id="resume-title">\${esc(d.resume.title)}</h2>
        <p class="meta">\${d.resume.volume ? esc(d.resume.volume) + " · " : ""}本章 \${nf(d.resume.words)}\${d.resume.target ? " / " + nf(d.resume.target) : ""} 字\${d.resume.hasPosition ? " · 已记住上次写作位置" : ""}</p>
      </div>
      <button class="btn primary" data-chapter="\${esc(d.resume.path)}">\${d.resume.recent ? "继续写作" : "打开待写章节"}</button>
    </section>\` : \`<section class="resume" aria-labelledby="resume-title">
      <h2 id="resume-title">\${d.chapters.length ? "所有章节已定稿" : "还没有章节"}</h2>
      <button class="btn primary" data-a="newChapter">\${d.chapters.length ? "写新一章" : "开始写第一章"}</button>
    </section>\`}

    \${indexCard(d.rag)}

    <details class="quick-start" id="quick-start" \${d.guideOpen ? "open" : ""}>
      <summary>快速上手</summary>
      <ul class="guide-steps">
        <li><b>写作</b><p>从书房开始第一章。写完保存，下次可以回到上次停留的位置。</p></li>
        <li><b>记录人物设定</b><p>把名字、别称和关系记在角色卡，正文里可用 [[角色名]] 引用。</p>
          <button class="btn" data-a="newCharacter">新建角色卡</button></li>
        <li><b>导出稿件</b><p>把稿件导出成 Word。也可以从命令面板导出纯文本。</p>
          <button class="btn" data-a="exportDocx" \${d.chapters.length ? "" : "disabled"}>导出 Word</button></li>
      </ul>
    </details>

    <div class="duo">
      <div class="ring">
        \${ring(d.todayWords, d.dailyTarget, d.todayRatio, d.todayDone)}
        <div class="cap">
          \${d.todayDone
            ? "今天达标了"
            : "今日已写" + (d.todayRemaining > 0 ? "，还差 " + nf(d.todayRemaining) + " 字" : "")}
        </div>
      </div>
      <div class="curve">
        <div class="h">
          <span class="t">近七天</span>
          <span class="v">\${totalDelta >= 0 ? "净增" : "净减"} <b>\${totalDelta >= 0 ? "+" : ""}\${nf(totalDelta)}</b> 字</span>
        </div>
        \${curve(d.week)}
      </div>
    </div>

    \${d.overdue.length ? \`
    <div class="sec">
      <div class="h"><span class="t">欠着读者</span><span class="c">\${d.overdue.length} 条线索到期未收</span></div>
      <div class="rows">
        \${d.overdue.map((f) => \`
          <div class="row debt">
            <span class="idx">\${f.due}</span>
            <span class="ttl">\${esc(f.note || f.id)}</span>
            <span class="note">\${esc(f.chapter)}埋下</span>
            <span class="tag warn">该收了</span>
          </div>\`).join("")}
      </div>
    </div>\` : ""}

    \${d.drafts.length ? \`<div class="sec">
      <div class="h"><span class="t">未完成</span><span class="c">\${d.drafts.length} 章</span></div>
      <div class="rows">
        \${d.drafts.slice(0, 8).map((c) => \`
          <button class="row" data-order="\${c.order}">
            <span class="idx">\${c.order}</span>
            <span class="ttl">\${esc(c.title)}</span>
            \${c.volume ? '<span class="vol">' + esc(c.volume) + "</span>" : ""}
            <span class="wc">\${nf(c.words)}\${c.target ? " / " + nf(c.target) : ""}</span>
            <span class="tag \${c.status === "draft" ? "draft" : ""}">\${c.status === "draft" ? "初稿" : "修改中"}</span>
          </button>\`).join("")}
      </div>
    </div>\` : ""}

    <div class="acts">
      \${d.resume ? '<button class="btn quiet" data-a="newChapter">写新一章</button>' : ""}
      <button class="btn quiet" data-a="stats">字数明细</button>
      <button class="btn quiet" data-a="recover">恢复草稿</button>
      <button class="btn quiet" data-a="graph">看人物关系</button>
      <button class="btn quiet" data-a="host">云端备份</button>
      <button class="btn quiet" data-a="settings">设置</button>
    </div>
  \`;
  bind();
}

function shelf(books) {
  if (!books.length) return "";
  return \`<div class="sec">
    <div class="h"><span class="t">最近作品</span></div>
    <div class="cards">\${books.map(r => \`
      <button class="card \${r.exists ? "" : "gone"}" data-recent="\${esc(r.path)}" title="\${esc(r.path)}">
        \${r.cover ? '<img alt="" class="cover" src="'+esc(r.cover)+'">' : '<span aria-hidden="true" class="cover">'+esc(Array.from(r.title).slice(0,3).join(""))+'</span>'}
        <span style="min-width:0">
          <span class="n">\${esc(r.title)}</span>
          <span class="p">\${r.exists ? esc(r.chapter || "打开作品") : "文件夹已移走 · 重新定位"}</span>
          \${r.position && r.exists ? '<span class="p">上次写到第 ' + nf(r.position.line + 1) + ' 行</span>' : ""}
        </span>
      </button>\`).join("")}
    </div>
  </div>\`;
}

function renderWelcome(d) {
  $("#root").innerHTML = \`
    <div class="welcome-close"><button class="btn quiet" data-a="close">关闭书房</button></div>
    <section class="welcome" aria-labelledby="welcome-title">
      <div>
        <h1 id="welcome-title">我的书房</h1>
        <p>给新书起个名字，开始写第一章。<br>也可以打开已有的作品文件夹，接着写。</p>
        <div class="acts">
          <button class="btn primary" data-a="newProject">新建作品</button>
          <button class="btn" data-a="openFolder">打开已有作品</button>
        </div>
      </div>
      <svg class="landscape" viewBox="0 0 420 300" fill="currentColor" aria-hidden="true">
        <defs>
          <linearGradient id="mist" x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="currentColor" stop-opacity=".68"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <circle cx="264" cy="82" r="32" fill="#d58a60" opacity=".86"/>
        <g fill="url(#mist)">
          <path opacity=".46" d="M37 180 85 144 99 143 163 78 170 81 180 73 202 103 216 110 240 139 270 106 284 96 295 102 321 88 359 134 396 146V200H37Z"/>
          <path opacity=".83" d="M104 203 174 145 185 144 222 104 233 112 248 131 261 137 282 160 296 151 315 128 334 120 344 104 359 95 382 127 402 137V207Z"/>
          <path d="M6 191 36 173 51 149 64 145 83 112 104 101 118 118 124 120 153 157 166 157 191 177 247 196 326 207H6Z"/>
        </g>
        <path opacity=".68" d="M14 207q42-3 63-25l11 6 16-9 12 3 12 12 48 13zM246 198q66-6 86-24l8 3 19-16 29 18 26 15z"/>
        <g stroke="currentColor" fill="none" stroke-linecap="round">
          <path opacity=".5" d="M24 213h89m-38 6h78m124-16h93m-73 7h30M151 258h81m-50 6h31m36-37h53M94 234h31"/>
          <path d="M86 191v-42m-11 14 11-10 10 10m-24 10 14-12 13 12m-30 10 17-13 16 13m-43 11v-23m-8 12 8-8 8 8m-19 8 11-9 10 8" stroke-width="2"/>
          <path d="M188 49q9 0 13 6 1-7 11-11m-59 13q6 0 9 4 1-5 8-7m43 19q5 0 9 4 1-5 7-7" stroke-width="1.6"/>
          <path d="M199 239v-40m-23 39q19 8 48-1m-45-1 19-32-3 30z" stroke-width="1.6"/>
        </g>
        <path d="M169 236q29 8 61-1l-10 10h-38zM202 205l15 26-15 2z"/>
      </svg>
    </section>
    \${shelf(d.recent)}
  \`;
  bind();
}

let shelfVisible = false;
function bind() {
  const toggle = $("#shelf-toggle");
  if (toggle) {
    const display = () => {
      $("#shelf").hidden = !shelfVisible;
      toggle.setAttribute("aria-expanded", String(shelfVisible));
    };
    display();
    toggle.onclick = () => { shelfVisible = !shelfVisible; display(); };
  }
  document.querySelectorAll("[data-chapter]").forEach((el) => {
    el.onclick = () => vscode.postMessage({ type: "resumeChapter", path: el.dataset.chapter });
  });
  document.querySelectorAll("[data-a]").forEach((el) => {
    el.onclick = () => {
      if (el.dataset.a === "rebuildIndex") {
        if (indexPending) return;
        indexPending = true;
        el.disabled = true;
        el.textContent = "正在准备…";
        $("#rag-index-status").textContent = "正在准备索引…";
      }
      vscode.postMessage({ type: el.dataset.a });
    };
  });
  const guide = $("#quick-start");
  if (guide) guide.ontoggle = () => {
    if (DATA.guideOpen === guide.open) return;
    DATA.guideOpen = guide.open;
    vscode.postMessage({ type: "quickStart", open: guide.open });
  };
  document.querySelectorAll("[data-order]").forEach((el) => {
    el.onclick = () => vscode.postMessage({ type: "openChapter", order: Number(el.dataset.order) });
  });
  document.querySelectorAll("[data-recent]").forEach((el) => {
    el.onclick = () => vscode.postMessage({ type: "openRecent", path: el.dataset.recent });
  });
}

window.addEventListener("message", (e) => {
  const msg = e.data;
  if (msg.type === "indexActionDone") {
    indexPending = false;
    render();
    return;
  }
  if (msg.type === "data") {
    DATA = msg.data;
    // 深色下水墨标题需要一点字重补偿，否则在近黑的背景上显得发飘
    document.body.classList.toggle("dark", Boolean(msg.dark));
    render();
  }
});

vscode.postMessage({ type: "ready" });
</script>
</body></html>`;
}
