import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { askQuestion, type ChatMessage } from "@novelpad/core";
import type { ProjectStore } from "../store";
import { CFG, CopilotConfig } from "./config";
import { collectQuestionFacts, type QuestionFact } from "./qa";

const VIEW_ID = "novelpad.copilot.chat";
const MAX_QUESTION_LENGTH = 2000;
const MAX_EXCERPT_LENGTH = 2400;

interface Turn {
  question: string;
  answer: string;
  facts: QuestionFact[];
}

function isIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function sourceExcerpt(document: vscode.TextDocument, anchor: string | undefined): { text: string; line: number } {
  const text = document.getText();
  const match = anchor ? text.indexOf(anchor) : -1;
  const center = match >= 0 ? document.positionAt(match).line : 0;
  const startLine = Math.max(0, center - 2);
  const endLine = Math.min(document.lineCount - 1, center + 12);
  const startOffset = document.offsetAt(document.lineAt(startLine).range.start);
  const endOffset = document.offsetAt(document.lineAt(endLine).range.end);
  const start = endOffset - startOffset > MAX_EXCERPT_LENGTH ? Math.max(startOffset, match - 600) : startOffset;
  const end = Math.min(endOffset, start + MAX_EXCERPT_LENGTH);
  return {
    text: `${start > startOffset ? "…" : ""}${text.slice(start, end)}${end < text.length ? "\n…" : ""}`,
    line: document.positionAt(start).line + 1,
  };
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
  private lastManuscript: vscode.TextEditor | undefined;
  private notice = "";
  private readonly subscriptions: vscode.Disposable;

  constructor(private readonly store: ProjectStore, private readonly config: CopilotConfig) {
    this.projectRoot = store.project?.root;
    this.subscriptions = vscode.Disposable.from(
      store.onDidChange((project) => {
        if (project?.root === this.projectRoot) return;
        this.projectRoot = project?.root;
        this.lastManuscript = undefined;
        this.clear();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(CFG.enabled)) this.render();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.updateManuscriptAvailability()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.updateManuscriptAvailability()),
    );
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    const messages = view.webview.onDidReceiveMessage((message: unknown) => {
      if (!message || typeof message !== "object") return;
      const { type, question, turn, fact, source, request } = message as Record<string, unknown>;
      if (type === "ready") this.render();
      else if (type === "stop") this.stop();
      else if (type === "clear") this.clear();
      else if (type === "ask" && typeof question === "string") void this.ask(question);
      else if (type === "manuscript") void this.focusManuscript();
      else if (type === "source" && isIndex(turn) && isIndex(fact) && isIndex(source) && isIndex(request)) {
        void this.showSource(view, turn, fact, source, request);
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

  private manuscriptEditor(): vscode.TextEditor | undefined {
    const isChapter = (editor: vscode.TextEditor | undefined) => editor && this.store.project?.chapters.some((chapter) => chapter.path === editor.document.uri.fsPath);
    const active = vscode.window.activeTextEditor;
    if (isChapter(active)) this.lastManuscript = active;
    const editor = this.lastManuscript;
    return editor && vscode.window.visibleTextEditors.includes(editor) && isChapter(editor) ? editor : undefined;
  }

  private updateManuscriptAvailability(): void {
    void this.view?.webview.postMessage({ type: "manuscript-availability", canReturn: Boolean(this.manuscriptEditor()) });
  }

  private async focusManuscript(): Promise<void> {
    const editor = this.manuscriptEditor();
    if (!editor) return;
    if (editor === vscode.window.activeTextEditor) {
      await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    } else {
      await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn });
    }
  }

  private async showSource(view: vscode.WebviewView, turnIndex: number, factIndex: number, sourceIndex: number, request: number): Promise<void> {
    const turn = this.turns[turnIndex];
    const source = turn?.facts[factIndex]?.sources[sourceIndex];
    if (!source) return;
    const project = this.store.project;
    const file = project?.entities.find((entity) => entity.relativePath === source.relativePath)
      ?? project?.chapters.find((chapter) => chapter.relativePath === source.relativePath);
    let excerpt;
    try {
      if (file) {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file.path));
        excerpt = sourceExcerpt(document, source.anchor);
      }
    } catch {
      // A referenced file can disappear between retrieval and preview.
    }
    if (this.view !== view || this.turns[turnIndex] !== turn) return;
    void view.webview.postMessage({ type: "source", request, excerpt });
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
    const retrieved = queries.flatMap((query) => collectQuestionFacts(project, query));
    const sourcesByFact = new Map<string, QuestionFact>();
    for (const fact of retrieved) {
      if (!sourcesByFact.has(fact.text)) sourcesByFact.set(fact.text, fact);
    }
    const facts = [...sourcesByFact.values()].slice(0, 12);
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
        { title: project.config.title, chapterOrder, facts: facts.map(({ text }) => text) },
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
      canReturn: Boolean(this.manuscriptEditor()),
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
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; padding: 10px 12px 0; }
    h1 { margin: 0; font-size: 14px; font-weight: 600; }
    #history, #reference { flex: 1; min-height: 0; overflow: auto; padding: 12px 12px 8px; }
    #empty, #status { color: var(--vscode-descriptionForeground); line-height: 1.5; }
    .message { margin: 0 0 12px; padding: 10px 11px; border-radius: 6px;
      background: var(--vscode-editor-background); border: 1px solid var(--vscode-sideBar-border, transparent); }
    .message.user { background: var(--vscode-list-inactiveSelectionBackground); }
    .message strong { display: block; margin-bottom: 4px; font-size: 0.9em; }
    .message p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
    details { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--vscode-sideBar-border, transparent);
      color: var(--vscode-descriptionForeground); line-height: 1.5; }
    summary { cursor: pointer; }
    ul { margin: 5px 0 0; padding-left: 16px; }
    li { margin-top: 8px; overflow-wrap: anywhere; }
    .source-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    #reference { overflow-wrap: anywhere; }
    #reference-title { margin: 10px 0 4px; font-size: 14px; }
    #reference-path { margin: 0; color: var(--vscode-descriptionForeground); }
    #reference-text { padding: 10px; background: var(--vscode-editor-background); border-left: 2px solid var(--vscode-textLink-foreground);
      white-space: pre-wrap; font: inherit; line-height: 1.65; }
    form { flex: 0 0 auto; padding: 10px 14px 14px; border-top: 1px solid var(--vscode-sideBar-border, transparent); }
    #status { margin-bottom: 8px; overflow-wrap: anywhere; }
    #status:empty { display: none; }
    textarea { display: block; width: 100%; min-height: 64px; resize: vertical; padding: 8px; border-radius: 5px;
      color: var(--vscode-input-foreground); background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent); font: inherit; line-height: 1.5; }
    textarea::placeholder { color: var(--vscode-input-placeholderForeground); }
    :is(textarea, button, summary, #reference-title):focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px; }
    button { border: 1px solid transparent; border-radius: 4px; padding: 5px 10px; font: inherit; cursor: pointer;
      background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
    button:hover:enabled { background: var(--vscode-button-hoverBackground); }
    button:disabled { opacity: 0.55; cursor: default; }
    button.secondary { background: transparent; color: var(--vscode-textLink-foreground); border-color: var(--vscode-sideBar-border, transparent); text-align: left; overflow-wrap: anywhere; }
    button.secondary:hover:enabled { background: var(--vscode-list-hoverBackground); }
    #clear { margin-left: auto; }
  </style>
</head>
<body>
  <header>
    <h1>Novel Copilot</h1>
    <button id="manuscript" class="secondary" type="button" hidden>回到正文</button>
  </header>
  <section id="history" aria-label="对话"></section>
  <section id="reference" aria-label="作品原文" hidden>
    <button id="back" class="secondary" type="button">返回对话</button>
    <h2 id="reference-title" tabindex="-1"></h2>
    <p id="reference-path"></p>
    <pre id="reference-text" aria-live="polite"></pre>
  </section>
  <form id="composer">
    <div id="status" role="status"></div>
    <textarea id="question" rows="3" aria-label="输入问题" maxlength="${MAX_QUESTION_LENGTH}" placeholder="问问作品设定…" disabled></textarea>
    <div class="actions">
      <button id="send" type="submit" disabled>发送</button>
      <button id="stop" type="button" hidden>停止</button>
      <button id="clear" class="secondary" type="button" hidden>清空对话</button>
    </div>
  </form>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const history = document.getElementById("history");
    const reference = document.getElementById("reference");
    const referenceTitle = document.getElementById("reference-title");
    const referencePath = document.getElementById("reference-path");
    const referenceText = document.getElementById("reference-text");
    const back = document.getElementById("back");
    const manuscript = document.getElementById("manuscript");
    const form = document.getElementById("composer");
    const status = document.getElementById("status");
    const question = document.getElementById("question");
    const send = document.getElementById("send");
    const stop = document.getElementById("stop");
    const clear = document.getElementById("clear");
    let unavailable = true;
    let awaitingResponse = false;
    let sourceRequest = 0;
    let sourceButtonId;
    let sourcePath;
    let historyOffset = 0;

    function updateSend() {
      send.disabled = unavailable || !question.value.trim();
    }

    function openReference(button, source, indexes) {
      sourceButtonId = button.id;
      sourcePath = source.relativePath;
      historyOffset = history.scrollTop;
      history.hidden = true;
      reference.hidden = false;
      referenceTitle.textContent = source.label;
      referencePath.textContent = sourcePath;
      referenceText.textContent = "正在读取原文…";
      reference.scrollTop = 0;
      referenceTitle.focus();
      vscode.postMessage({ type: "source", ...indexes, request: ++sourceRequest });
    }

    function closeReference() {
      if (reference.hidden) return;
      ++sourceRequest;
      reference.hidden = true;
      history.hidden = false;
      history.scrollTop = historyOffset;
      document.getElementById(sourceButtonId)?.focus({ preventScroll: true });
      sourceButtonId = undefined;
      sourcePath = undefined;
    }

    function message(role, text, facts = [], turnIndex = 0, opened = new Set()) {
      const article = document.createElement("article");
      article.className = "message " + role;
      const label = document.createElement("strong");
      label.textContent = role === "user" ? "你" : "Novel Copilot";
      const content = document.createElement("p");
      content.textContent = text;
      article.append(label, content);
      if (facts.length) {
        const details = document.createElement("details");
        details.id = "facts-" + turnIndex;
        details.open = opened.has(details.id);
        const summary = document.createElement("summary");
        summary.textContent = "本轮参考资料（" + facts.length + " 条）";
        const list = document.createElement("ul");
        facts.forEach((fact, factIndex) => {
          const item = document.createElement("li");
          item.textContent = fact.text;
          const sources = document.createElement("div");
          sources.className = "source-list";
          fact.sources.forEach((source, sourceIndex) => {
            const button = document.createElement("button");
            button.id = "source-" + turnIndex + "-" + factIndex + "-" + sourceIndex;
            button.type = "button";
            button.className = "secondary";
            button.textContent = source.label;
            button.setAttribute("aria-label", "查看原文：" + source.label);
            button.addEventListener("click", () => openReference(button, source, { turn: turnIndex, fact: factIndex, source: sourceIndex }));
            sources.append(button);
          });
          if (sources.childElementCount) item.append(sources);
          list.append(item);
        });
        details.append(summary, list);
        article.append(details);
      }
      return article;
    }

    window.addEventListener("message", ({ data }) => {
      if (data.type === "manuscript-availability") manuscript.hidden = !data.canReturn;
      if (data.type === "source" && !reference.hidden && data.request === sourceRequest) {
        referenceText.textContent = data.excerpt?.text || (data.excerpt ? "原文件为空。" : "原文件已移动、删除或无法读取。");
        if (data.excerpt) referencePath.textContent = sourcePath + " · 第 " + data.excerpt.line + " 行起";
      }
      if (data.type !== "state") return;
      if (!data.turns.length) closeReference();
      const wasAtEnd = history.scrollHeight - history.clientHeight - history.scrollTop <= 24;
      const active = document.activeElement;
      const historyFocusId = history.contains(active) ? active.id || active.parentElement?.id : undefined;
      const opened = new Set(Array.from(history.querySelectorAll("details[open]"), (entry) => entry.id));
      const oldOffset = history.scrollTop;
      history.replaceChildren();
      data.turns.forEach((turn, index) => history.append(message("user", turn.question), message("assistant", turn.answer, turn.facts, index, opened)));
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
      manuscript.hidden = !data.canReturn;
      send.hidden = Boolean(data.pending);
      stop.hidden = !data.pending;
      clear.hidden = !data.turns.length || Boolean(data.pending);
      updateSend();
      if (!history.hidden) {
        history.scrollTop = wasAtEnd || awaitingResponse ? history.scrollHeight : oldOffset;
        const replacement = historyFocusId && document.getElementById(historyFocusId);
        if (replacement) (replacement.tagName === "DETAILS" ? replacement.firstElementChild : replacement)?.focus({ preventScroll: true });
      }
      if (awaitingResponse && (active === question || active === send || active === document.body) && data.pending) stop.focus();
      if (active === stop && !unavailable) question.focus();
      awaitingResponse = false;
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
      awaitingResponse = true;
      updateSend();
      vscode.postMessage({ type: "ask", question: text });
    });
    stop.addEventListener("click", () => vscode.postMessage({ type: "stop" }));
    back.addEventListener("click", closeReference);
    reference.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeReference();
    });
    manuscript.addEventListener("click", () => {
      closeReference();
      vscode.postMessage({ type: "manuscript" });
    });
    clear.addEventListener("click", () => {
      question.value = "";
      vscode.postMessage({ type: "clear" });
    });
    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
