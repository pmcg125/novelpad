import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { askQuestion, type ChatMessage } from "@novelpad/core";
import type { ProjectStore } from "../store";
import { CFG, CopilotConfig } from "./config";
import { collectFacts } from "./qa";

const VIEW_ID = "novelpad.copilot.chat";
const MAX_QUESTION_LENGTH = 2000;

interface Turn {
  question: string;
  answer: string;
  facts: string[];
}

export function registerCopilotChat(store: ProjectStore, context: vscode.ExtensionContext): void {
  const chat = new CopilotChatView(store, new CopilotConfig(context.secrets));
  context.subscriptions.push(chat, vscode.window.registerWebviewViewProvider(VIEW_ID, chat));
}

class CopilotChatView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private projectRoot: string | undefined;
  private readonly turns: Turn[] = [];
  private pending: { controller: AbortController; question: string } | undefined;
  private notice = "";
  private readonly subscriptions: vscode.Disposable;

  constructor(private readonly store: ProjectStore, private readonly config: CopilotConfig) {
    this.projectRoot = store.project?.root;
    this.subscriptions = vscode.Disposable.from(
      store.onDidChange((project) => {
        if (project?.root === this.projectRoot) return;
        this.projectRoot = project?.root;
        this.clear();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(CFG.enabled)) this.render();
      }),
    );
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    const messages = view.webview.onDidReceiveMessage((message: unknown) => {
      if (!message || typeof message !== "object" || !("type" in message)) return;
      if (message.type === "ready") this.render();
      else if (message.type === "stop") this.stop();
      else if (message.type === "clear") this.clear();
      else if (message.type === "ask" && "question" in message && typeof message.question === "string") {
        void this.ask(message.question);
      }
    });
    view.onDidDispose(() => {
      messages.dispose();
      if (this.view !== view) return;
      this.view = undefined;
      this.stop();
    });
    view.webview.html = renderHtml(randomBytes(16).toString("base64"));
  }

  private get disabledReason(): string {
    if (!this.store.project) return "请先打开一部作品。";
    if (!this.config.read().enabled) return "Novel Copilot 已在设置中关闭。";
    return "";
  }

  private async ask(input: string): Promise<void> {
    const question = input.trim();
    const project = this.store.project;
    if (this.pending) return;
    if (this.disabledReason || !project || !question || question.length > MAX_QUESTION_LENGTH) {
      this.render(question);
      return;
    }

    const recent = this.turns.slice(-4);
    const history: ChatMessage[] = recent.flatMap((turn) => [
      { role: "user", content: turn.question },
      { role: "assistant", content: turn.answer },
    ]);
    const queries = [question, ...recent.map((turn) => turn.question).reverse()];
    const facts = [...new Set(queries.flatMap((query) => collectFacts(project, query)))].slice(0, 12);
    const active = vscode.window.activeTextEditor?.document.uri.fsPath;
    const chapterOrder = project.chapters.find((chapter) => chapter.path === active)?.frontmatter.order;
    const pending = { controller: new AbortController(), question };
    this.pending = pending;
    this.notice = "";
    this.render();

    let draft: string | undefined;
    try {
      const { provider, cfg } = await this.config.provider("edit");
      if (this.pending !== pending) return;
      const result = await askQuestion(
        provider,
        question,
        { title: project.config.title, chapterOrder, facts },
        { history, signal: pending.controller.signal, timeoutMs: cfg.timeoutMs },
      );
      if (this.pending !== pending) return;
      if (!result.result) throw new Error("模型未返回回答。");
      this.turns.push({ question, answer: result.result, facts });
    } catch (error) {
      if (this.pending !== pending) return;
      const message = error instanceof Error ? error.message : String(error);
      this.notice = /401|403/.test(message)
        ? "模型服务拒绝请求，请检查 Copilot 的 API Key 和服务权限。"
        : `回答失败：${message}`;
      draft = question;
    } finally {
      if (this.pending === pending) {
        this.pending = undefined;
        this.render(draft);
      }
    }
  }

  private stop(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = undefined;
    pending.controller.abort();
    this.notice = "已停止生成。";
    this.render(pending.question);
  }

  private clear(): void {
    this.pending?.controller.abort();
    this.pending = undefined;
    this.turns.length = 0;
    this.notice = "";
    this.render();
  }

  private render(draft?: string): void {
    void this.view?.webview.postMessage({
      type: "state",
      turns: this.turns,
      pending: this.pending?.question,
      notice: this.notice,
      disabledReason: this.disabledReason,
      draft,
    });
  }

  dispose(): void {
    this.pending?.controller.abort();
    this.pending = undefined;
    this.subscriptions.dispose();
  }
}

function renderHtml(nonce: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style nonce="${nonce}">
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body { height: 100vh; margin: 0; display: flex; flex-direction: column; color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background); font: var(--vscode-font-size) var(--vscode-font-family); }
    h1 { margin: 0; padding: 12px 14px 0; font-size: 14px; font-weight: 600; }
    #history { flex: 1; overflow: auto; padding: 14px 14px 8px; }
    #empty, #status { color: var(--vscode-descriptionForeground); line-height: 1.5; }
    .message { margin: 0 0 12px; padding: 10px 11px; border-radius: 6px;
      background: var(--vscode-editor-background); border: 1px solid var(--vscode-sideBar-border, transparent); }
    .message.user { background: var(--vscode-list-inactiveSelectionBackground); }
    .message strong { display: block; margin-bottom: 4px; font-size: 0.9em; }
    .message p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
    details { margin-top: 8px; color: var(--vscode-descriptionForeground); line-height: 1.5; }
    summary { cursor: pointer; }
    ul { padding-left: 20px; }
    li { margin-top: 5px; overflow-wrap: anywhere; }
    form { flex: 0 0 auto; padding: 10px 14px 14px; border-top: 1px solid var(--vscode-sideBar-border, transparent); }
    #status { margin-bottom: 8px; overflow-wrap: anywhere; }
    #status:empty { display: none; }
    textarea { display: block; width: 100%; min-height: 64px; resize: vertical; padding: 8px; border-radius: 5px;
      color: var(--vscode-input-foreground); background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent); font: inherit; line-height: 1.5; }
    textarea::placeholder { color: var(--vscode-input-placeholderForeground); }
    textarea:focus-visible, button:focus-visible, summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
    .actions { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
    button { border: 1px solid transparent; border-radius: 4px; padding: 5px 10px; font: inherit; cursor: pointer;
      background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
    button:hover:enabled { background: var(--vscode-button-hoverBackground); }
    button:disabled { opacity: 0.55; cursor: default; }
    #clear { margin-left: auto; background: transparent; color: var(--vscode-descriptionForeground); }
  </style>
</head>
<body>
  <h1>Novel Copilot</h1>
  <section id="history" aria-label="对话"></section>
  <form id="composer">
    <div id="status" role="status"></div>
    <textarea id="question" rows="3" aria-label="输入问题" maxlength="${MAX_QUESTION_LENGTH}" placeholder="问问作品设定…" disabled></textarea>
    <div class="actions">
      <button id="send" type="submit" disabled>发送</button>
      <button id="stop" type="button" hidden>停止</button>
      <button id="clear" type="button" hidden>清空对话</button>
    </div>
  </form>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const history = document.getElementById("history");
    const form = document.getElementById("composer");
    const status = document.getElementById("status");
    const question = document.getElementById("question");
    const send = document.getElementById("send");
    const stop = document.getElementById("stop");
    const clear = document.getElementById("clear");
    let unavailable = true;

    function updateSend() {
      send.disabled = unavailable || !question.value.trim();
    }

    function message(role, text, facts = []) {
      const article = document.createElement("article");
      article.className = "message " + role;
      const label = document.createElement("strong");
      label.textContent = role === "user" ? "你" : "Novel Copilot";
      const content = document.createElement("p");
      content.textContent = text;
      article.append(label, content);
      if (facts.length) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "参考设定（" + facts.length + " 条）";
        const list = document.createElement("ul");
        for (const fact of facts) {
          const item = document.createElement("li");
          item.textContent = fact;
          list.append(item);
        }
        details.append(summary, list);
        article.append(details);
      }
      return article;
    }

    window.addEventListener("message", ({ data }) => {
      if (data.type !== "state") return;
      history.replaceChildren();
      for (const turn of data.turns) {
        history.append(message("user", turn.question), message("assistant", turn.answer, turn.facts));
      }
      if (data.pending) history.append(message("user", data.pending));
      if (!data.turns.length && !data.pending) {
        const empty = document.createElement("p");
        empty.id = "empty";
        empty.textContent = data.disabledReason || "可根据当前作品的设定，询问角色、情节或世界观。";
        history.append(empty);
      }
      unavailable = Boolean(data.disabledReason || data.pending);
      status.textContent = data.pending ? "正在查阅设定…" : data.notice || (data.turns.length ? data.disabledReason : "");
      question.disabled = unavailable;
      if (data.draft && !question.value) question.value = data.draft;
      send.hidden = Boolean(data.pending);
      stop.hidden = !data.pending;
      clear.hidden = !data.turns.length || Boolean(data.pending);
      updateSend();
      history.scrollTop = history.scrollHeight;
    });

    question.addEventListener("input", updateSend);
    question.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (send.disabled) return;
      const text = question.value.trim();
      question.value = "";
      unavailable = true;
      updateSend();
      vscode.postMessage({ type: "ask", question: text });
    });
    stop.addEventListener("click", () => vscode.postMessage({ type: "stop" }));
    clear.addEventListener("click", () => {
      question.value = "";
      vscode.postMessage({ type: "clear" });
    });
    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
