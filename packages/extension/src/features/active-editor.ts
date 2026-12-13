/**
 * 「当前要操作的编辑器」解析。
 *
 * 这个坑已经踩了三次：
 *   1. 聊天面板「插入正文」（LESSONS #25）
 *   2. 决策模型「审查本章」
 *   3. 将来任何「从 UI 触发、但要操作编辑器」的命令
 *
 * 根因都一样：`vscode.window.activeTextEditor` 跟着**焦点**走。命令从
 * 命令面板 / webview / 菜单触发时，焦点已经离开编辑器，它就变成 undefined。
 * 于是命令要么报「请先打开一个文件」，要么静默什么都不做。
 *
 * 解法：记住最后一次「真的在编辑器里」的文本编辑器，需要时回落到它。
 * 注意只记文本编辑器（不记 webview / 输出面板），并且记住的是 URI 而不是
 * 编辑器对象——编辑器对象在关闭标签后可能失效。
 */
import * as vscode from "vscode";

let lastUri: vscode.Uri | undefined;
let lastPosition: vscode.Position | undefined;

/** 由扩展入口在编辑器变化 / 光标移动时调用 */
export function rememberActiveEditor(editor: vscode.TextEditor | undefined): void {
  if (!editor) return;
  // 只记磁盘上的文件，不记 untitled / 输出面板等
  if (!["file", "novelpad-body"].includes(editor.document.uri.scheme)) return;
  lastUri = editor.document.uri;
  lastPosition = editor.selection.active;
}

export function rememberedUri(): vscode.Uri | undefined {
  return lastUri;
}

export function rememberedPosition(): vscode.Position | undefined {
  return lastPosition;
}

/**
 * 解析「现在该操作哪个编辑器」。
 *
 * 优先级：
 *   1. 当前活跃的编辑器（焦点还在编辑器里，最常见）
 *   2. 记住的最后那个（焦点跑到命令面板 / webview 上）
 *
 * @param predicate 只接受符合条件的文档（比如「必须是 chapters/*.md」）
 */
export async function resolveEditor(
  predicate?: (doc: vscode.TextDocument) => boolean,
): Promise<vscode.TextEditor | undefined> {
  const ok = (e: vscode.TextEditor) => !predicate || predicate(e.document);

  const active = vscode.window.activeTextEditor;
  if (active && ok(active)) return active;

  if (!lastUri) return undefined;
  const existing = vscode.workspace.textDocuments.find((d) => d.uri.toString() === lastUri!.toString());
  if (existing && (!predicate || predicate(existing))) {
    // 文档还开着：可能只是被别的视图盖住了，直接拿它的编辑器
    const ed = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === existing.uri.toString());
    if (ed) return ed;
    return vscode.window.showTextDocument(existing, { viewColumn: vscode.ViewColumn.One, preserveFocus: true });
  }

  try {
    const doc = await vscode.workspace.openTextDocument(lastUri);
    if (predicate && !predicate(doc)) return undefined;
    return await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preserveFocus: true });
  } catch {
    return undefined;
  }
}
