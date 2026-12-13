import * as vscode from "vscode";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { splitManuscript, type Chapter } from "@novelpad/core";
import type { ProjectStore } from "../store";

export const BODY = "novelpad-body";
export const bodyUri = (file: string) => vscode.Uri.file(file).with({ scheme: BODY });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export const sameFile = (a: string, b: string) => path.relative(a, b) === "";
export const openDocument = (file: string, scheme: string) =>
  vscode.workspace.textDocuments.find((d) => d.uri.scheme === scheme && sameFile(d.uri.fsPath, file));

export function readSource(file: string): string {
  const data = fs.readFileSync(file);
  const text = data.toString("utf8");
  if (!Buffer.from(text).equals(data)) throw new Error("请先将文件另存为 UTF-8 编码。");
  return text;
}

// 不截断原稿。临时文件与原稿放在同一卷，替换前核对磁盘内容与编辑基线。
export function replaceSource(file: string, expected: string, next: string): void {
  if (openDocument(file, "file")?.isDirty) throw new Error("原文件尚有未保存的编辑，请先保存或关闭原文件。");
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.nlink !== 1 || !(st.mode & 0o222)) throw new Error("文件只读或属于链接，请另存副本。");
  fs.accessSync(file, fs.constants.W_OK);
  const tmp = path.join(path.dirname(file), ".novelpad-" + randomUUID() + ".tmp");
  try {
    fs.writeFileSync(tmp, next, { flag: "wx", mode: st.mode });
    if (readSource(file) !== expected) throw new Error("磁盘上的文件已更改，未覆盖外部版本。");
    fs.renameSync(tmp, file);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* 已移动或未创建 */ }
  }
}

export function failure(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code;
  if (code === "ENOENT") return "找不到原文件，请确认作品位置。";
  if (code === "ENOSPC") return "磁盘空间不足，请先释放空间。";
  if (code && ["EPERM", "EACCES", "EBUSY", "EROFS"].includes(code)) return "文件只读或正在被占用，请检查权限后重试。";
  return e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message : "无法写入文件，请检查保存位置和权限。";
}

interface Baseline { source: string; prefix: string; stat: vscode.FileStat }
function diskStat(file: string): vscode.FileStat {
  const st = fs.statSync(file);
  return { type: vscode.FileType.File, ctime: st.birthtimeMs, mtime: st.mtimeMs, size: st.size };
}
interface Draft { file: string; title: string; body: string; base: string; time: number }

// 文件名仍是原有 .md 路径，编辑器保留原生输入法、撤销、批注、补全和热退出。
// 只允许当前作品实际扫描到的章节，不能用自定义 URI 读写任意路径。
export class Manuscripts implements vscode.FileSystemProvider, vscode.Disposable {
  private readonly changes = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.changes.event;
  private readonly sources = new Map<string, Baseline>();
  private readonly timers = new Map<vscode.TextDocument, NodeJS.Timeout>();
  private readonly blocked = new Set<string>();
  private readonly drafts: string;
  // 不同会话的草稿互不覆盖。未决定是否恢复旧稿时，新一轮保存只能清理自己的草稿。
  private readonly session = randomUUID();
  private readonly backupTimers = new Map<vscode.TextDocument, NodeJS.Timeout>();
  private readonly backedUp = new Map<string, number>();
  private readonly recovering = new Map<string, string>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  private readonly ready: Promise<void>;
  private initialized = false;

  constructor(private store: ProjectStore, context: vscode.ExtensionContext) {
    this.drafts = path.join((context.storageUri ?? context.globalStorageUri).fsPath, "manuscripts");
    this.status.name = "正文保存状态";
    this.status.command = "novelpad.recoverDraft";
    this.ready = new Promise((resolve) => {
      this.subscriptions.push(store.onDidChange((p) => {
        if (!this.initialized) {
          this.initialized = true;
          resolve();
          if (p) {
            for (const doc of vscode.workspace.textDocuments) this.checkRestored(doc);
            void this.recover(true);
          }
        }
        for (const [file, base] of this.sources) {
          const doc = openDocument(file, BODY);
          // readFile 到 onDidOpenTextDocument 之间会收到上一次保存触发的刷新。
          // 只允许关闭事件释放基线，避免快速切章后第一次保存失去原稿。
          if (!doc) continue;
          if (doc.isDirty) continue;
          try {
            if (readSource(file) !== base.source) {
              this.changes.fire([{ type: vscode.FileChangeType.Changed, uri: doc.uri }]);
            }
          } catch { /* 文件移走时保留仍打开的编辑器，保存时提示另存。 */ }
        }
      }));
    });
    this.subscriptions.push(
      this.status, this.changes,
      vscode.workspace.registerFileSystemProvider(BODY, this, { isCaseSensitive: process.platform !== "win32" }),
      vscode.commands.registerCommand("novelpad.recoverDraft", () => this.recover(false)),
      vscode.window.onDidChangeActiveTextEditor(() => this.showStatus()),
      vscode.workspace.onDidOpenTextDocument(doc => {
        if (this.initialized) this.checkRestored(doc);
      }),
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (document.uri.scheme !== BODY) return;
        this.showStatus();
        clearTimeout(this.timers.get(document));
        this.timers.delete(document);
        if (!document.isDirty) {
          this.stopBackup(document);
          return;
        }
        // 连续输入时，不能靠停笔触发备份。
        if (!this.backupTimers.has(document)) {
          this.backupTimers.set(document, setTimeout(() => {
            this.backupTimers.delete(document);
            if (!document.isClosed && document.isDirty) this.backup(document);
          }, 700));
        }
        this.timers.set(document, setTimeout(() => {
          this.timers.delete(document);
          if (document.isClosed || !document.isDirty) return;
          this.backup(document);
          if (this.blocked.has(document.uri.fsPath)) return;
          const config = vscode.workspace.getConfiguration("novelpad", document.uri);
          if (config.get<boolean>("autoSave", true)) void document.save();
        }, 1400));
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.uri.scheme !== BODY) return;
        if (!doc.isDirty) {
          const file = doc.uri.fsPath;
          this.stopBackup(doc);
          this.removeDraft(this.draftPath(file));
          const restored = this.recovering.get(file);
          if (restored) this.removeDraft(restored);
          this.recovering.delete(file);
          this.backedUp.delete(file);
          this.blocked.delete(file);
        }
        this.showStatus();
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (doc.uri.scheme !== BODY) return;
        clearTimeout(this.timers.get(doc));
        this.timers.delete(doc);
        this.stopBackup(doc);
        this.recovering.delete(doc.uri.fsPath);
        this.backedUp.delete(doc.uri.fsPath);
        this.sources.delete(doc.uri.fsPath);
        this.blocked.delete(doc.uri.fsPath);
      }),
    );
  }

  // 异常退出后，宿主可从自己的备份直接还原脏文档，不调用 readFile。
  // 仅在本机草稿正文与编辑器一致、磁盘原稿哈希也吻合时恢复写入基线。
  private checkRestored(doc: vscode.TextDocument) {
    if (doc.uri.scheme !== BODY || doc.isClosed) return;
    const file = doc.uri.fsPath;
    try {
      const c = this.chapter(doc.uri);
      if (!doc.isDirty && this.sources.has(file)) return;
      const source = readSource(c.path);
      const { body, prefix } = splitManuscript(source, c.frontmatter.title);
      const current = doc.getText().replace(/\r\n/g, "\n");
      if (!doc.isDirty) {
        if (current === body.replace(/\r\n/g, "\n")) this.sources.set(file, { source, prefix, stat: diskStat(c.path) });
        return;
      }
      const baseline = hash(source);
      const draft = this.readDrafts().find(d => {
        if (!sameFile(d.file, file) || d.base !== baseline) return false;
        const saved = d.body.replace(/\r\n/g, "\n");
        return current === saved || current === saved + "\n";
      });
      if (!draft) {
        this.sources.delete(file);
        this.blocked.add(file);
        return;
      }
      this.sources.set(file, { source, prefix, stat: diskStat(c.path) });
      this.recovering.set(file, draft.path);
      this.backedUp.set(file, doc.version);
      this.blocked.delete(file);
    } catch {
      this.sources.delete(file);
      this.blocked.add(file);
    } finally { this.showStatus(); }
  }

  private stopBackup(doc: vscode.TextDocument) {
    clearTimeout(this.backupTimers.get(doc));
    this.backupTimers.delete(doc);
  }

  private showStatus() {
    const doc = vscode.window.activeTextEditor?.document;
    if (doc?.uri.scheme !== BODY) return this.status.hide();
    this.status.text = this.blocked.has(doc.uri.fsPath) ? "$(warning) 保存受阻" :
      doc.isDirty ? (this.backedUp.get(doc.uri.fsPath) === doc.version ? "$(history) 已备份草稿" : "$(edit) 尚未保存") : "$(check) 已保存";
    this.status.tooltip = "查看可恢复的正文草稿";
    this.status.show();
  }

  private chapter(uri: vscode.Uri): Chapter {
    const c = this.store.project?.chapters.find((item) => sameFile(item.path, uri.fsPath));
    if (!c || uri.authority || uri.query || uri.fragment || !this.store.project) throw vscode.FileSystemError.FileNotFound("未找到本书章节");
    const rel = path.relative(fs.realpathSync(this.store.project.root), fs.realpathSync(c.path));
    if (rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) throw vscode.FileSystemError.NoPermissions("章节不在作品目录内");
    return c;
  }

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    await this.ready;
    // 这是正文视图的版本号。脏稿的版本保持到写入时再做逐字比较，避免宿主抢先提供“覆盖”。
    const base = this.sources.get(uri.fsPath);
    if (base && openDocument(uri.fsPath, BODY)?.isDirty) return base.stat;
    return diskStat(this.chapter(uri).path);
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    await this.ready;
    const c = this.chapter(uri);
    const source = readSource(c.path);
    const { prefix, body } = splitManuscript(source, c.frontmatter.title);
    const doc = openDocument(c.path, BODY);
    if (!doc?.isDirty) this.sources.set(uri.fsPath, { source, prefix, stat: diskStat(c.path) });
    return Buffer.from(body);
  }

  writeFile(uri: vscode.Uri, data: Uint8Array, opts: { create: boolean; overwrite: boolean }): void {
    const file = uri.fsPath;
    try {
      if (!opts.overwrite) throw vscode.FileSystemError.FileExists(uri);
      const c = this.chapter(uri);
      const doc = openDocument(file, BODY);
      if (!this.sources.has(file) && doc) this.checkRestored(doc);
      const base = this.sources.get(file);
      if (!base) throw new Error("原稿已变化或缺少恢复记录，请另存正文并对照磁盘原稿。");
      const body = Buffer.from(data).toString("utf8");
      const prefix = base.prefix && base.prefix !== "\uFEFF" && !base.prefix.endsWith("\n") && body
        ? base.prefix + (base.source.includes("\r\n") ? "\r\n" : "\n") : base.prefix;
      const source = prefix + body;
      replaceSource(c.path, base.source, source);
      this.sources.set(file, { source, prefix, stat: diskStat(c.path) });
      this.blocked.delete(file);
      this.store.scheduleRefresh();
    } catch (e) {
      this.blocked.add(file);
      const doc = openDocument(file, BODY);
      if (doc) this.backup(doc);
      this.showStatus();
      void vscode.window.showWarningMessage(failure(e), "另存我的正文", "查看磁盘原稿").then(async (action) => {
        if (action === "另存我的正文") await this.preview(Buffer.from(data).toString("utf8"));
        if (action === "查看磁盘原稿" && fs.existsSync(file)) await vscode.window.showTextDocument(vscode.Uri.file(file));
      });
      throw new Error(failure(e));
    }
  }

  // 属性编辑只改变被隐藏的前缀，不让已打开的正文在下次保存时复原旧标题。
  updatePrefix(c: Chapter, before: string, after: string, title: string) {
    const doc = openDocument(c.path, BODY);
    if (doc?.isDirty) throw new Error("请先保存正文，再修改章节属性。");
    const base = doc && this.sources.get(doc.uri.fsPath);
    const { prefix, body } = splitManuscript(after, title);
    if (base && (before !== base.source || body !== before.slice(base.prefix.length))) {
      throw new Error("稿件已变化，请重新打开章节后再试。");
    }
    replaceSource(c.path, before, after);
    if (doc) this.sources.set(doc.uri.fsPath, { source: after, prefix, stat: diskStat(c.path) });
  }

  private draftPath(file: string) { return path.join(this.drafts, hash(file) + "-" + this.session + ".json"); }
  private removeDraft(target: string) {
    try { fs.unlinkSync(target); } catch { /* 没有草稿 */ }
  }

  private backup(doc: vscode.TextDocument) {
    const file = doc.uri.fsPath;
    if (this.backedUp.get(file) === doc.version) return;
    if (!this.sources.has(file)) this.checkRestored(doc);
    const draft: Draft = {
      file, title: this.store.project?.chapters.find((c) => sameFile(c.path, file))?.frontmatter.title ?? path.basename(file),
      body: doc.getText(), base: this.sources.has(file) ? hash(this.sources.get(file)!.source) : "", time: Date.now(),
    };
    try {
      fs.mkdirSync(this.drafts, { recursive: true });
      const target = this.draftPath(file);
      fs.writeFileSync(target + ".tmp", JSON.stringify(draft), { mode: 0o600 });
      fs.renameSync(target + ".tmp", target);
      this.backedUp.set(file, doc.version);
      this.showStatus();
    } catch {
      void vscode.window.showWarningMessage("本地草稿暂时无法写入，请立即手动保存或复制正文。");
    }
  }

  private async preview(body: string) {
    const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: body });
    await vscode.window.showTextDocument(doc, { preview: false });
  }

  private readDrafts() {
    const list: (Draft & { path: string })[] = [];
    let names: string[];
    try { names = fs.readdirSync(this.drafts); } catch { return list; }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const d: Draft = JSON.parse(readSource(path.join(this.drafts, name)));
        if (typeof d.body !== "string" || typeof d.file !== "string" || !this.store.project?.chapters.some((c) => sameFile(c.path, d.file))) continue;
        list.push({ ...d, path: path.join(this.drafts, name) });
      } catch { /* 逐个读取，损坏的草稿不能阻止其他章节恢复。 */ }
    }
    return list.sort((a, b) => b.time - a.time);
  }

  private async recover(startup: boolean) {
    const list = this.readDrafts();
    if (!list.length) {
      if (!startup) void vscode.window.showInformationMessage("当前作品没有待恢复的正文草稿。");
      return;
    }
    if (startup && !await vscode.window.showInformationMessage("发现本机保存的正文草稿，原文件没有被覆盖。", "查看草稿")) return;
    const pick = await vscode.window.showQuickPick(list.map((d) => ({
      label: d.title, description: new Date(d.time).toLocaleString("zh-CN"), draft: d,
    })), { title: "恢复正文草稿", placeHolder: "选择要查看的章节" });
    if (!pick) return;
    const d = pick.draft;
    let doc: vscode.TextDocument;
    try { doc = await vscode.workspace.openTextDocument(bodyUri(d.file)); }
    catch { return this.preview(d.body); }
    if (doc.isDirty && doc.getText() === d.body && this.recovering.get(doc.uri.fsPath) === d.path) {
      await vscode.window.showTextDocument(doc, { preview: false });
      return;
    }
    const unchanged = this.sources.has(doc.uri.fsPath) && hash(readSource(d.file)) === d.base;
    const canRestore = !doc.isDirty && unchanged;
    const choice = await vscode.window.showInformationMessage(
      canRestore ? "可将草稿放回编辑器，也可以先打开独立副本。" : "原稿或编辑器已有改动，请另开副本对照。",
      { modal: true }, "打开副本", ...(canRestore ? ["恢复到正文"] : []), ...(!doc.isDirty ? ["丢弃草稿"] : []));
    if (choice === "打开副本") await this.preview(d.body);
    if (choice === "丢弃草稿" && !doc.isDirty) this.removeDraft(d.path);
    if (choice === "恢复到正文" && canRestore && !doc.isDirty && hash(readSource(d.file)) === d.base) {
      const editor = await vscode.window.showTextDocument(doc, { preview: false });
      if (doc.isDirty || hash(readSource(d.file)) !== d.base) return this.preview(d.body);
      if (await editor.edit((e) => e.replace(new vscode.Range(0, 0, doc.lineCount, 0), d.body))) {
        this.recovering.set(doc.uri.fsPath, d.path);
      }
    }
  }

  watch() { return new vscode.Disposable(() => {}); }
  readDirectory(): never { throw vscode.FileSystemError.NoPermissions(); }
  createDirectory(): never { throw vscode.FileSystemError.NoPermissions(); }
  rename(): never { throw vscode.FileSystemError.NoPermissions(); }
  delete(): never { throw vscode.FileSystemError.NoPermissions(); }
  dispose() {
    for (const timer of this.backupTimers.values()) clearTimeout(timer);
    for (const [doc, timer] of this.timers) {
      clearTimeout(timer);
      if (!doc.isClosed && doc.isDirty) this.backup(doc);
    }
    this.subscriptions.forEach((s) => s.dispose());
  }
}
