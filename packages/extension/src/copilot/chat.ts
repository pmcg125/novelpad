import * as vscode from "vscode";
import type { ChatMessage, LLMProvider } from "@novelpad/core";
import type { VersionManager } from "../features/version";
import { extractInsertable, safeInsertPosition } from "./chat-rules";

/** 只接受宿主保存的回答，在仍然可见的章节里插入一次可撤销的修改。 */
export async function insertAnswer(editor: vscode.TextEditor, answer: string, version: VersionManager, model: string) {
  const { body, fromFence } = extractInsertable(answer);
  if (!body) return void vscode.window.showWarningMessage("这条回答里没有可插入的正文。");
  const caret = editor.selection.active;
  const line = editor.document.uri.scheme === "novelpad-body" ? caret.line : safeInsertPosition(editor.document.getText(), caret.line);
  const position = line === caret.line ? caret : new vscode.Position(line, 0);
  const ok = await editor.edit(edit => edit.insert(position, "\n\n" + body + "\n"));
  if (!ok) return void vscode.window.showWarningMessage("插入失败，请检查正文是否只读。");
  version.markAI(editor.document.uri, { model });
  vscode.window.setStatusBarMessage("已插入 " + body.length + " 字" + (fromFence ? "（仅取正文）" : ""), 4000);
}

export async function* streamOf(
  provider: LLMProvider,
  messages: ChatMessage[],
  signal: AbortSignal,
  timeoutMs: number,
): AsyncGenerator<{ type: "reasoning" | "content"; text: string }> {
  if (typeof provider.streamEvents === "function") {
    for await (const ev of provider.streamEvents({ messages, maxTokens: 1600, temperature: 0.4, signal, timeoutMs })) {
      if (ev.type === "reasoning" || ev.type === "content") yield { type: ev.type, text: ev.text };
    }
    return;
  }
  const r = await provider.complete({ messages, maxTokens: 1600, temperature: 0.4, signal, timeoutMs });
  if (r.reasoning) yield { type: "reasoning", text: r.reasoning };
  yield { type: "content", text: r.text };
}
