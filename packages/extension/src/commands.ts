/**
 * 命令：新建章节 / 角色、导出、统计、检查
 */
import * as vscode from "vscode";
import { exportDocx, exportTxt, resolveProfile } from "@novelpad/core";
import type { ProjectStore } from "./store";
import type { Linter } from "./features/linter";
import { chapterStatusLabel, type ChaptersProvider } from "./views/chapters";
import { registerWordStats } from "./views/word-stats";
import type { EntitiesProvider } from "./views/entities";
import { chapterTemplate } from "./templates";
import { availableChapterOrder, writeNewChapter } from "./chapter-files";
import type { Details } from "./views/details";
import { bodyUri, BODY, failure, sameFile, openDocument } from "./features/manuscript";

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") return false;
    throw error;
  }
}

export function registerCommands(
  store: ProjectStore,
  linter: Linter,
  chapters: ChaptersProvider,
  entities: EntitiesProvider,
  details: Details,
): vscode.Disposable[] {
  const d: vscode.Disposable[] = [];
  const cmd = (id: string, fn: (...a: any[]) => unknown) => d.push(vscode.commands.registerCommand(id, async (...args) => {
    try { return await fn(...args); }
    catch (e) { void vscode.window.showErrorMessage(failure(e)); }
  }));

  cmd("novelpad.initProject", async () => {
    const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, openLabel: "选择作品文件夹" });
    if (!picked?.[0]) return;
    const root = picked[0];
    const cfg = vscode.Uri.joinPath(root, ".novelpad", "config.json");
    if (!(await exists(cfg))) {
      const title = (await vscode.window.showInputBox({
        prompt: "给作品起个名字",
        value: "未命名作品",
        validateInput: (value) => value.trim() ? undefined : "请输入作品名",
      }))?.trim();
      if (!title) return;

      for (const dir of [".novelpad", "chapters", "outline", "characters", "world/locations", "world/factions", "world/items"]) {
        await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(root, ...dir.split("/")));
      }
      const ignore = vscode.Uri.joinPath(root, ".novelpad", ".gitignore");
      if (!(await exists(ignore))) await vscode.workspace.fs.writeFile(ignore, Buffer.from("index/\ncache/\n"));
      const config = { title, chaptersDir: "chapters", outlineDir: "outline", exportProfile: "default" };
      await vscode.workspace.fs.writeFile(cfg, Buffer.from(JSON.stringify(config, null, 2) + "\n"));
    }

    const current = store.root ?? vscode.workspace.workspaceFolders?.[0]?.uri;
    if (current?.toString() !== root.toString()) {
      await vscode.commands.executeCommand("vscode.openFolder", root, { forceNewWindow: false });
      return;
    }
    await store.refresh();
    if (store.project) await vscode.commands.executeCommand("novelpad.studioHome.focus", { preserveFocus: true });
    chapters.refresh();
    entities.refresh();
  });

  cmd("novelpad.newChapter", async () => {
    const root = store.root;
    if (!root) return void vscode.window.showWarningMessage("请先打开一个作品（含 .novelpad 的文件夹）");
    const project = store.project;
    const next = (project?.chapters.length ?? 0) + 1;
    const maxOrder = project?.chapters.length ? Math.max(...project.chapters.map((c) => c.frontmatter.order)) : 0;
    const dir = vscode.Uri.joinPath(root, project?.config.chaptersDir ?? "chapters");
    const order = await availableChapterOrder(dir.fsPath, Math.max(next, maxOrder + 1));
    const title = await vscode.window.showInputBox({ prompt: "章节标题", value: `第${order}章`, validateInput: (v) => (v.trim() ? undefined : "标题不能为空") });
    if (!title?.trim()) return;
    const lastVolume = project?.chapters.find((c) => c.frontmatter.order === maxOrder)?.frontmatter.volume;
    const volume = await vscode.window.showInputBox({ prompt: "所属卷（可留空）", value: lastVolume ?? "" });
    if (volume === undefined) return;
    const fileName = `${String(order).padStart(3, "0")}.md`;
    const content = chapterTemplate({ order, title: title.trim(), volume: volume.trim() || undefined });
    const uri = vscode.Uri.joinPath(dir, fileName);
    try {
      await writeNewChapter(uri.fsPath, content);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        void vscode.window.showWarningMessage(`章节文件 ${fileName} 已存在，原文件已保留。请重试新建章节。`);
        return;
      }
      throw error;
    }
    await store.refresh();
    await vscode.commands.executeCommand("novelpad.openChapter", { path: uri.fsPath });
  });

  cmd("novelpad.newCharacter", () => details.open({}));
  cmd("novelpad.editChapter", (arg?: { resourceUri?: vscode.Uri }) => details.chapter(arg?.resourceUri?.fsPath));
  cmd("novelpad.viewSource", async (arg?: { resourceUri?: vscode.Uri }) => {
    const file = arg?.resourceUri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
    const project = store.project;
    if (!file || !project || ![...project.chapters, ...project.entities].some(item => sameFile(item.path, file))) return;
    const body = openDocument(file, BODY);
    if (body?.isDirty && !await body.save()) return;
    await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
  });

  cmd("novelpad.openChapter", async (ch?: { path: string }) => {
    if (!ch?.path) return;
    const chapter = store.project?.chapters.find(c => sameFile(c.path, ch.path));
    if (!chapter) return void vscode.window.showWarningMessage("未能读取该章节，请检查文件位置或章节属性。");
    const raw = openDocument(chapter.path, "file");
    if (raw?.isDirty && !await raw.save()) return;
    await vscode.window.showTextDocument(bodyUri(chapter.path), { preview: false });
  });

  cmd("novelpad.jumpChapter", async () => {
    const project = store.project;
    if (!project?.chapters.length) return;
    const active = vscode.window.activeTextEditor?.document.uri.fsPath;
    const items = project.chapters.map((chapter) => {
      const { title, volume, status } = chapter.frontmatter;
      return {
        label: title,
        description: [volume, chapterStatusLabel(status), `${chapter.wordCount.toLocaleString()} 字`].filter(Boolean).join(" · "),
        detail: chapter.path === active ? `当前章节 · ${chapter.relativePath}` : chapter.relativePath,
        chapter,
      };
    });
    const picked = await vscode.window.showQuickPick(items, {
      title: "跳到章节",
      placeHolder: "搜索标题、卷名或文件名",
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked || store.project?.root !== project.root) return;
    const chapter = store.project.chapters.find((item) => item.path === picked.chapter.path);
    if (chapter) await vscode.commands.executeCommand("novelpad.openChapter", chapter);
  });

  cmd("novelpad.openEntity", async (e?: { path: string }) => {
    if (!e?.path) return;
    const entity = store.project?.entities.find(item => sameFile(item.path, e.path));
    if (!entity) return;
    if (entity.kind === "character") return details.open({ character: entity });
    await vscode.window.showTextDocument(vscode.Uri.file(entity.path), { preview: false });
  });

  cmd("novelpad.exportTxt", () => exportWith("txt"));
  cmd("novelpad.exportDocx", () => exportWith("docx"));

  async function exportWith(format: "txt" | "docx"): Promise<void> {
    const project = store.project;
    if (!project) return void vscode.window.showWarningMessage("请先打开一个作品");
    const profileName = project.config.exportProfile ?? vscode.workspace.getConfiguration("novelpad").get<string>("exportProfile", "default");
    const profile = resolveProfile(profileName ?? "default");
    const safe = project.config.title.replace(/[\\/:*?"<>|]/g, "_");
    const ext = format === "txt" ? "txt" : "docx";
    const defaultUri = vscode.Uri.joinPath(vscode.Uri.file(project.root), "dist", `${safe}.${ext}`);
    const picked = await vscode.window.showSaveDialog({
      defaultUri,
      filters: format === "txt" ? { "文本": ["txt"] } : { "Word": ["docx"] },
      saveLabel: `导出 ${format.toUpperCase()}`,
    });
    if (!picked) return;
    if (picked.scheme !== "file" || !picked.fsPath.toLowerCase().endsWith("." + ext)) {
      return void vscode.window.showErrorMessage("请将导出文件保存为 ." + ext + " 格式，以免覆盖原稿。");
    }
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.isDirty && project.chapters.some(c => sameFile(c.path, doc.uri.fsPath)) && !await doc.save()) {
        return void vscode.window.showErrorMessage("章节未保存，已停止导出。请先处理保存提示。");
      }
    }
    await store.refresh();
    const saved = store.project;
    if (!saved || saved.root !== project.root || project.chapters.some(c => !saved.chapters.some(now => now.path === c.path))) {
      return void vscode.window.showErrorMessage("作品或章节列表发生变化，请检查后重新导出。");
    }
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(picked, ".."));
    if (format === "txt") {
      await vscode.workspace.fs.writeFile(picked, Buffer.from("\uFEFF" + exportTxt(saved, profile), "utf8"));
    } else {
      const buf = await exportDocx(saved, profile);
      await vscode.workspace.fs.writeFile(picked, buf);
    }
    const action = await vscode.window.showInformationMessage(`已导出 ${picked.fsPath}`, "打开文件", "打开所在文件夹");
    if (action === "打开文件") void vscode.env.openExternal(picked);
    if (action === "打开所在文件夹") void vscode.commands.executeCommand("revealFileInOS", picked);
  }

  cmd("novelpad.check", async () => {
    const diags = await linter.run();
    const errors = diags.filter((x) => x.severity === "error").length;
    const warns = diags.filter((x) => x.severity === "warning").length;
    if (!diags.length) void vscode.window.showInformationMessage("NovelPad：全部检查通过 ✓");
    else void vscode.window.showInformationMessage(`NovelPad：${diags.length} 个问题（${errors} 错误，${warns} 警告）`, "查看问题").then((r) => {
      if (r) void vscode.commands.executeCommand("workbench.actions.view.problems");
    });
  });

  d.push(registerWordStats(store));

  cmd("novelpad.refresh", async () => {
    await store.refresh();
  });

  return d;
}
