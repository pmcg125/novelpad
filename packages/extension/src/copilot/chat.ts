/**
 * Novel Copilot 聊天面板（右侧常驻）。
 *
 * 为什么是 WebviewPanel(ViewColumn.Beside) 而不是「右侧辅助栏视图」：
 * 本项目基线 VS Code 1.85 的扩展 API 里，`views` 贡献点的 location
 * 只认 activitybar / sidebar / panel —— 辅助栏（secondaryBar）要 1.90
 * 才转正，`vscode.d.ts` 里连 ViewContainerLocation 枚举都没有。所以
 * 「右侧」在这里只能用与图谱 / 思考过程一致的常驻面板实现。
 *
 * 设计约束（来自产品底线）：
 * - 永远保证正文可编辑、可选、可复制：聊天面板不碰编辑器，作者要采纳
 *   回答里的某段文字时，用「插入」按钮走 workspace.applyEdit，而不是
 *   把正文塞进一个不可选的 webview 文本框。
 * - 推理过程可见、用小说家口吻：流式时把 reasoning 单独渲染在气泡顶部。
 * - 接地：回答只依据设定事实 + 当前章，没有就坦白「设定里没提到」，
 *   不编造人物与情节。
 */
import * as vscode from "vscode";
import {
  assembleContext,
  buildChatMessages,
  type AssembledContext,
  type ChatMessage,
  type ChatTurn,
  type LLMProvider,
} from "@novelpad/core";
import type { ProjectStore } from "../store";
import type { VersionManager } from "../features/version";
import { CopilotConfig } from "./config";
import { collectFacts } from "./qa";
import { extractInsertable, safeInsertPosition } from "./chat-rules";

const PANEL_VIEW = "novelpad.copilotChat";

let panel: vscode.WebviewPanel | undefined;
let currentStore: ProjectStore | undefined;
/** 面板活着期间记住 config，pushMeta 要读 key 是否存在 */
let currentConfig: CopilotConfig | undefined;
/** 插入正文时要打 AI 来源标记（见 features/version.ts 的 AI 分账） */
let currentVersion: VersionManager | undefined;
/**
 * 最后一个有正文的编辑器。
 *
 * 为什么需要它：点击聊天面板时焦点在 webview 上，
 * `vscode.window.activeTextEditor` 会变成 undefined，「插入正文」就会
 * 报「先打开一章正文」——但作者明明刚在写。所以要记住最后一次的编辑器。
 *
 * 只在「是作品内的 markdown」时更新，避免记住输出面板、设置页之类。
 */
let lastDocUri: vscode.Uri | undefined;
let lastSelection: vscode.Position | undefined;

/** 会话历史（内存级，面板关闭即清；作者要长期留存可复制走） */
let history: ChatTurn[] = [];
let busy = false;
let abort: AbortController | undefined;
/**
 * 面板刚创建时 webview 脚本还没跑起来，此时直接 ask 会被丢掉。
 * 把问题暂存，等视图发来 ready 再冲出去——比 setTimeout 猜时间可靠。
 */
let pendingQuestion: string | undefined;
/** webview 脚本是否已经跑起来（收到过 ready）。false 时消息会被丢 */
let viewReady = false;

export function openCopilotChat(
  store: ProjectStore,
  config: CopilotConfig,
  version?: VersionManager,
): void {
  currentStore = store;
  currentConfig = config;
  if (version) currentVersion = version;

  if (panel) {
    panel.reveal(vscode.ViewColumn.Beside, false);
    void pushMeta();
    return;
  }

  panel = vscode.window.createWebviewPanel(
    PANEL_VIEW,
    "Novel Copilot",
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [],
    },
  );
  panel.iconPath = new vscode.ThemeIcon("sparkle");
  viewReady = false;
  panel.webview.html = shell();
  panel.webview.onDidReceiveMessage((msg) => void onMessage(store, config, msg));
  panel.onDidDispose(() => {
    panel = undefined;
    currentStore = undefined;
    history = [];
    abort?.abort();
    abort = undefined;
    busy = false;
    viewReady = false;
    pendingQuestion = undefined;
  });

  void pushMeta();
}

/** 关闭面板（供 toggle 命令用） */
export function closeCopilotChat(): void {
  panel?.dispose();
}

/**
 * 记住最后一个「作品内的 markdown」编辑器与光标位置。
 * 由扩展入口在 onDidChangeActiveTextEditor / onDidChangeTextEditorSelection 时调用。
 */
export function rememberEditor(uri: vscode.Uri, position: vscode.Position): void {
  lastDocUri = uri;
  lastSelection = position;
}

/** 取出可插入的编辑器：优先当前活跃的，否则回落到记住的那个 */
async function resolveInsertTarget(): Promise<vscode.TextEditor | undefined> {
  const active = vscode.window.activeTextEditor;
  if (active && /\.md$/i.test(active.document.uri.fsPath)) return active;

  if (!lastDocUri) return undefined;
  // 文档可能已被关闭
  let doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === lastDocUri!.toString());
  if (!doc) {
    try {
      doc = await vscode.workspace.openTextDocument(lastDocUri);
    } catch {
      return undefined; // 文件已删除
    }
  }
  return vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preserveFocus: true });
}

export function isCopilotChatOpen(): boolean {
  return !!panel;
}

/** 项目 / 编辑器变化时刷新顶部的「正在聊哪本书 / 哪一章」 */
export function refreshCopilotChat(): void {
  if (panel) void pushMeta();
}

/**
 * 把一段文字（如选中内容）交给聊天并打开面板。
 * 供「问问 Copilot：这段怎么回事」与图谱「问 Copilot」调用。
 *
 * 面板可能是新建的（脚本还没 ready）也可能是复用的（已 ready）：
 * 前者暂存问题等 ready 冲出去，后者直接发。用 viewReady 区分，
 * 不靠 setTimeout 猜时长。
 */
export function askCopilotChat(
  question: string,
  store: ProjectStore,
  config: CopilotConfig,
  version?: VersionManager,
): void {
  const fresh = !panel;
  openCopilotChat(store, config, version);
  if (fresh && !viewReady) {
    pendingQuestion = question;
    return;
  }
  void onMessage(store, config, { type: "ask", text: question });
}

/* ============================================================
 * 宿主 → 视图
 * ============================================================ */

async function pushMeta(): Promise<void> {
  if (!panel) return;
  const store = currentStore;
  const project = store?.project;
  const cfg = vscode.workspace.getConfiguration();
  const model = cfg.get<string>("novelpad.copilot.model", "deepseek-v4.1-flash");
  const hasKey = !!(await currentConfig?.getApiKey());
  const doc = vscode.window.activeTextEditor?.document;
  const chapter = doc && project ? project.chapters.find((c) => c.path === doc.uri.fsPath) : undefined;

  await panel.webview.postMessage({
    type: "meta",
    book: project?.config.title ?? null,
    chapter: chapter ? { order: chapter.frontmatter.order, title: chapter.frontmatter.title } : null,
    model,
    hasKey,
    history,
  });
}

/* ============================================================
 * 视图 → 宿主
 * ============================================================ */

async function onMessage(store: ProjectStore, config: CopilotConfig, msg: { type: string; [k: string]: unknown }): Promise<void> {
  currentConfig = config;

  if (msg.type === "ready") {
    viewReady = true;
    await pushMeta();
    if (pendingQuestion) {
      const q = pendingQuestion;
      pendingQuestion = undefined;
      await runChat(store, config, q);
    }
    return;
  }

  if (msg.type === "setkey") {
    await CopilotConfig.promptApiKey(config.secrets);
    await pushMeta();
    return;
  }

  if (msg.type === "clear") {
    if (busy) return;
    history = [];
    await panel?.webview.postMessage({ type: "cleared" });
    return;
  }

  if (msg.type === "stop") {
    abort?.abort();
    return;
  }

  if (msg.type === "insert") {
    // 把某条 assistant 回答插入当前章节光标处（一次可撤销编辑）
    const raw = typeof msg.text === "string" ? msg.text : "";
    if (!raw.trim()) return;

    // 只取正文。聊天的「这么起手试试」「小提醒：…」是交谈，不是稿子。
    const { body, fromFence } = extractInsertable(raw);
    if (!body) return void vscode.window.showWarningMessage("这条回答里没有可插入的正文");

    // 焦点在 webview 上时 activeTextEditor 是 undefined，所以要回落到
    // 「记住的最后一个 markdown 编辑器」。否则作者刚写完、点插入，
    // 会莫名其妙被告知「先打开一章正文」。
    const editor = await resolveInsertTarget();
    if (!editor) return void vscode.window.showWarningMessage("先打开一章正文，再插入");

    // 光标用记住的位置（webview 抢焦点后 editor.selection 不再是作者的）
    const remembered = lastSelection && editor.document.uri.toString() === lastDocUri?.toString()
      ? lastSelection
      : editor.selection.active;

    // 别插进 frontmatter：那会让章节解析整个失败，看起来像「文件丢了」
    const safeLine = safeInsertPosition(editor.document.getText(), remembered.line);
    const at = safeLine === remembered.line ? remembered : new vscode.Position(safeLine, 0);

    const inserted = await editor.edit(
      (eb) => eb.insert(at, "\n\n" + body + "\n"),
      { undoStopBefore: true, undoStopAfter: true },
    );
    if (!inserted) {
      void vscode.window.showWarningMessage("插入失败，文件可能被锁定");
      return;
    }
    // 与续写 / 改写一致：这段是 AI 写的，标出来，时间线才能「撤销这次 AI」。
    // 必须在 edit 之后——那时文档已含新内容，flush 才会把它一起存档。
    currentVersion?.markAI(editor.document.uri, { model: vscode.workspace.getConfiguration().get<string>("novelpad.copilot.model") });

    // 反馈插了多少、插的是哪部分：只插代码块时明确说一声，
    // 作者才知道那句「小提醒」没跟着进稿子。
    const n = body.length;
    if (fromFence) {
      void vscode.window.setStatusBarMessage(`已插入正文 ${n} 字（只取代码块，未含说明）`, 4000);
      await panel?.webview.postMessage({ type: "inserted", chars: n, fromFence: true });
    } else {
      void vscode.window.setStatusBarMessage(`已插入 ${n} 字`, 4000);
      await panel?.webview.postMessage({ type: "inserted", chars: n, fromFence: false });
    }
    return;
  }

  if (msg.type === "ask") {
    if (busy) return;
    const question = typeof msg.text === "string" ? msg.text.trim() : "";
    if (!question) return;
    await runChat(store, config, question);
    return;
  }
}

async function runChat(store: ProjectStore, config: CopilotConfig, question: string): Promise<void> {
  if (!panel) return;
  const project = store.project;

  const cfg = config.read();
  if (!cfg.enabled) {
    await panel.webview.postMessage({ type: "error", text: "Novel Copilot 已停用（novelpad.copilot.enabled=false）" });
    return;
  }

  // 先回显用户这句
  await panel.webview.postMessage({ type: "user", text: question });

  // 组装接地材料：当前章上下文 + 相关设定事实
  const doc = vscode.window.activeTextEditor?.document;
  const chapter = doc && project ? project.chapters.find((c) => c.path === doc.uri.fsPath) : undefined;
  let ctx: AssembledContext | undefined;
  if (project && chapter && doc) {
    const live = doc.getText();
    const fmEnd = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(live)?.[0].length ?? 0;
    ctx = assembleContext(project, { chapter: { ...chapter, content: live.slice(fmEnd), wordCount: 0 } });
  }
  const facts = project ? collectFacts(project, question) : [];

  const messages = buildChatMessages({ ctx, facts, history, question });

  busy = true;
  abort = new AbortController();
  await panel.webview.postMessage({ type: "start" });

  let answer = "";
  let reasoning = "";
  try {
    const { provider } = await config.provider("edit");
    for await (const ev of streamOf(provider, messages, abort.signal)) {
      if (ev.type === "reasoning") {
        reasoning += ev.text;
        await panel.webview.postMessage({ type: "reasoning", text: ev.text });
      } else if (ev.type === "content") {
        answer += ev.text;
        await panel.webview.postMessage({ type: "delta", text: ev.text });
      }
    }
    if (!answer.trim()) {
      await panel.webview.postMessage({ type: "error", text: "模型没有返回内容，再问一次试试" });
    } else {
      history.push({ role: "user", content: question });
      history.push({ role: "assistant", content: answer.trim() });
      // 只保留最近 12 轮，避免上下文无限膨胀
      if (history.length > 24) history = history.slice(-24);
      await panel.webview.postMessage({ type: "done", reasoning: reasoning || undefined });
    }
  } catch (e) {
    const err = e as Error & { status?: number };
    if (abort?.signal.aborted) {
      await panel.webview.postMessage({ type: "done", aborted: true, partial: answer || undefined });
    } else if (/API Key|401|403/.test(err.message)) {
      await panel.webview.postMessage({ type: "needKey" });
    } else {
      await panel.webview.postMessage({ type: "error", text: err.message + (err.status ? ` [HTTP ${err.status}]` : "") });
    }
  } finally {
    busy = false;
    abort = undefined;
  }
}

/**
 * 走流式；provider 若不支持 streamEvents（自定义 provider），退回 complete。
 */
async function* streamOf(
  provider: LLMProvider,
  messages: ChatMessage[],
  signal: AbortSignal,
): AsyncGenerator<{ type: "reasoning" | "content"; text: string }> {
  if (typeof provider.streamEvents === "function") {
    for await (const ev of provider.streamEvents({ messages, maxTokens: 1600, temperature: 0.4, signal })) {
      if (ev.type === "reasoning" || ev.type === "content") yield { type: ev.type, text: ev.text };
    }
    return;
  }
  const r = await provider.complete({ messages, maxTokens: 1600, temperature: 0.4, signal });
  if (r.reasoning) yield { type: "reasoning", text: r.reasoning };
  yield { type: "content", text: r.text };
}

/* ============================================================
 * HTML
 * ============================================================ */

function shell(): string {
  const style = `
  :root {
    --bg: var(--vscode-editor-background);
    --panel: var(--vscode-sideBar-background);
    --fg: var(--vscode-foreground);
    --muted: var(--vscode-descriptionForeground);
    --faint: var(--vscode-disabledForeground);
    --border: var(--vscode-panel-border);
    --accent: var(--vscode-textLink-foreground);
    --input: var(--vscode-input-background);
    --input-border: var(--vscode-input-border);
    --btn: var(--vscode-button-background);
    --btn-fg: var(--vscode-button-foreground);
    --btn-hover: var(--vscode-button-hoverBackground);
    --user: var(--vscode-inputOption-activeBackground);
    --serif: "LXGW WenKai Screen", "LXGW WenKai", "Kaiti SC", "KaiTi", var(--vscode-font-family);
  }
  * { box-sizing: border-box; margin: 0; }
  html, body { height: 100%; }
  body {
    font-family: var(--vscode-font-family);
    font-size: 13px; color: var(--fg); background: var(--bg);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .meta {
    flex: none; display: flex; align-items: center; gap: 8px;
    padding: 7px 12px; border-bottom: 1px solid var(--border); background: var(--panel);
    font-size: 11.5px; color: var(--muted);
  }
  .meta .book { color: var(--fg); font-weight: 600; }
  .meta .spacer { margin-left: auto; }
  .meta button {
    font: inherit; font-size: 11px; color: var(--muted); background: none;
    border: 1px solid var(--border); border-radius: 5px; padding: 2px 8px; cursor: pointer;
  }
  .meta button:hover { color: var(--fg); border-color: var(--accent); }
  .warn {
    flex: none; padding: 6px 12px; font-size: 11.5px; color: var(--vscode-inputValidation-warningForeground);
    background: var(--vscode-inputValidation-warningBackground); border-bottom: 1px solid var(--border);
    display: none; align-items: center; gap: 8px;
  }
  .warn.show { display: flex; }
  .warn a { color: var(--accent); cursor: pointer; text-decoration: underline; }
  .log { flex: 1 1 auto; overflow-y: auto; padding: 14px 14px 8px; }
  .empty { color: var(--faint); text-align: center; padding: 40px 20px; line-height: 1.9; }
  .empty .t { font-family: var(--serif); font-size: 15px; color: var(--muted); }
  .msg { margin-bottom: 16px; }
  .msg .who { font-size: 10.5px; color: var(--faint); letter-spacing: .04em; margin-bottom: 4px; }
  .msg.user .bubble {
    background: var(--user); border: 1px solid var(--border); border-radius: 8px;
    padding: 7px 11px; white-space: pre-wrap; word-break: break-word;
  }
  .msg.assistant .bubble { padding: 2px 2px; line-height: 1.75; }
  .msg.assistant .bubble p { margin: 0 0 .55em; }
  .msg.assistant .bubble p:last-child { margin-bottom: 0; }
  .msg.assistant .bubble ul, .msg.assistant .bubble ol { margin: 0 0 .55em; padding-left: 1.3em; }
  .msg.assistant .bubble code { background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
  .msg.assistant .bubble pre { background: var(--vscode-textCodeBlock-background); padding: 8px 10px; border-radius: 6px; overflow-x: auto; }
  .reasoning {
    font-family: var(--serif); font-size: 12.5px; color: var(--muted); opacity: .9;
    border-left: 2px solid var(--accent); padding: 2px 0 2px 10px; margin: 0 0 8px;
    white-space: pre-wrap; word-break: break-word;
  }
  .reasoning::before { content: "✎ 在想"; display: block; font-family: var(--vscode-font-family); font-size: 10px; color: var(--faint); letter-spacing: .06em; margin-bottom: 2px; }
  .cursor { display: inline-block; width: 6px; height: 1em; background: var(--accent); vertical-align: -2px; animation: blink 1s steps(1) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
  .acts { margin-top: 7px; display: none; gap: 8px; }
  .acts.show { display: flex; }
  .acts button {
    font: inherit; font-size: 11px; color: var(--muted); background: none;
    border: 1px solid var(--border); border-radius: 5px; padding: 2px 9px; cursor: pointer;
  }
  .acts button:hover { color: var(--fg); border-color: var(--accent); }
  .err { color: var(--vscode-errorForeground); font-size: 12px; }
  .composer { flex: none; border-top: 1px solid var(--border); background: var(--panel); padding: 10px 12px; }
  .suggestions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .suggestions button {
    font: inherit; font-size: 11.5px; color: var(--muted); background: var(--bg);
    border: 1px solid var(--border); border-radius: 12px; padding: 3px 10px; cursor: pointer;
  }
  .suggestions button:hover { color: var(--accent); border-color: var(--accent); }
  .row { display: flex; gap: 8px; align-items: flex-end; }
  textarea {
    flex: 1 1 auto; font: inherit; font-size: 13px; color: var(--fg); background: var(--input);
    border: 1px solid var(--input-border); border-radius: 7px; padding: 7px 10px; resize: none;
    max-height: 120px; line-height: 1.5; font-family: var(--vscode-font-family);
  }
  textarea:focus { outline: 1px solid var(--accent); }
  .send {
    flex: none; font: inherit; font-size: 12.5px; color: var(--btn-fg); background: var(--btn);
    border: none; border-radius: 7px; padding: 8px 16px; cursor: pointer; }
  .send:hover { background: var(--btn-hover); }
  .send:disabled { opacity: .5; cursor: default; }
  .send.stop { background: var(--vscode-inputValidation-errorBackground); color: var(--vscode-inputValidation-errorForeground); }
  `;

  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<style>${style}</style></head><body>
  <div class="meta">
    <span class="book" id="book">未打开作品</span>
    <span id="chapter"></span>
    <span class="spacer"></span>
    <span id="model"></span>
    <button id="clear">清空</button>
  </div>
  <div class="warn" id="warn"></div>
  <div class="log" id="log"></div>
  <div class="composer">
    <div class="suggestions" id="sug">
      <button data-q="林晚现在知道哪些事？有没有前后矛盾？">查一致性</button>
      <button data-q="这一章的节奏怎么样，哪里该收哪里该放？">看节奏</button>
      <button data-q="帮我想一段沈默进场的写法，别太刻意">想要怎么写</button>
      <button data-q="目前有哪些伏笔还没回收？">伏笔清单</button>
    </div>
    <div class="row">
      <textarea id="input" placeholder="问 Novel Copilot 关于这本书的任何事…（Enter 发送，Shift+Enter 换行）" rows="1"></textarea>
      <button class="send" id="send">发送</button>
    </div>
  </div>
<script>
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const log = $("log");
  let streaming = null; // 当前正在流式的 assistant 气泡 {bubble, reasoning, cursor}

  function esc(s){ return (s||"").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])).replace(/"/g, "&quot;"); }

  function setMeta(m){
    $("book").textContent = m.book || "未打开作品";
    $("chapter").textContent = m.chapter ? ("· 第 " + m.chapter.order + " 章 " + m.chapter.title) : "";
    $("model").textContent = m.model || "";
    if (m.hasKey === false) showWarn("还没配置 API Key，Copilot 无法回答。<a id='setkey'>配置 Key</a>");
    else hideWarn();
    // 恢复历史
    if (m.history && m.history.length && !log.children.length) {
      for (const h of m.history) {
        if (h.role === "user") addUser(h.content);
        else addAssistant(h.content, false);
      }
      scroll();
    }
  }

  function showWarn(html){ const w=$("warn"); w.innerHTML=html; w.classList.add("show"); const k=$("setkey"); if(k) k.onclick=()=>vscode.postMessage({type:"setkey"}); }
  function hideWarn(){ $("warn").classList.remove("show"); }

  function clearEmpty(){ const e=log.querySelector(".empty"); if(e) e.remove(); }

  function addUser(text){
    clearEmpty();
    const d=document.createElement("div"); d.className="msg user";
    d.innerHTML='<div class="who">你</div><div class="bubble">'+esc(text)+'</div>';
    log.appendChild(d); scroll();
  }

  function addAssistant(text, withActions){
    clearEmpty();
    const d=document.createElement("div"); d.className="msg assistant";
    const bubble=document.createElement("div"); bubble.className="bubble";
    bubble.innerHTML = text ? window.__md(text) : "";
    d.innerHTML='<div class="who">Novel Copilot</div>';
    d.appendChild(bubble);
    if (withActions !== false && text) {
      const acts=document.createElement("div"); acts.className="acts show";
      const ins=document.createElement("button"); ins.textContent="插入正文";
      ins.onclick=()=>vscode.postMessage({type:"insert", text: text});
      acts.appendChild(ins);
      d.appendChild(acts);
    }
    log.appendChild(d); scroll();
    return d;
  }

  function startStream(){
    clearEmpty();
    const d=document.createElement("div"); d.className="msg assistant";
    const re=document.createElement("div"); re.className="reasoning"; re.style.display="none";
    const bubble=document.createElement("div"); bubble.className="bubble";
    const cur=document.createElement("span"); cur.className="cursor";
    d.innerHTML='<div class="who">Novel Copilot</div>';
    d.appendChild(re); d.appendChild(bubble); bubble.appendChild(cur);
    log.appendChild(d); scroll();
    streaming={ d, re, bubble, cur, raw:"" };
  }

  function onReasoning(t){
    if(!streaming) startStream();
    if(streaming.re.style.display==="none") streaming.re.textContent="";
    streaming.re.style.display=""; streaming.re.textContent+=t; scroll();
  }
  function onDelta(t){
    if(!streaming) startStream();
    streaming.raw+=t;
    streaming.bubble.innerHTML = window.__md(streaming.raw);
    streaming.bubble.appendChild(streaming.cur); scroll();
  }
  function endStream(aborted){
    if(!streaming) return;
    const { bubble, raw } = streaming;
    streaming.cur && streaming.cur.remove();
    if (raw.trim()) {
      const acts=document.createElement("div"); acts.className="acts show";
      const ins=document.createElement("button"); ins.textContent="插入正文";
      ins.onclick=()=>vscode.postMessage({type:"insert", text: raw});
      acts.appendChild(ins);
      if (aborted) { const s=document.createElement("span"); s.style.cssText="font-size:11px;color:var(--faint);align-self:center"; s.textContent="（已停止）"; acts.appendChild(s); }
      streaming.d.appendChild(acts);
    } else if (!aborted) {
      bubble.innerHTML='<span class="err">（没有内容）</span>';
    }
    streaming=null; scroll();
  }
  function failStream(msg){
    if(!streaming) startStream();
    streaming.cur && streaming.cur.remove();
    streaming.bubble.innerHTML='<span class="err">'+esc(msg)+'</span>';
    streaming=null;
  }

  function scroll(){ log.scrollTop = log.scrollHeight; }

  // 轻提示：面板底部浮一行，2.5 秒后消失
  let toastTimer = null;
  function toast(text){
    let el = document.getElementById('toast');
    if(!el){
      el = document.createElement('div');
      el.id = 'toast';
      el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:96px;padding:6px 12px;border-radius:6px;'
        + 'background:var(--panel);border:1px solid var(--border);color:var(--muted);font-size:11.5px;'
        + 'text-align:center;pointer-events:none;transition:opacity .2s;z-index:9;';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    if(toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>{ el.style.opacity='0'; }, 2500);
  }

  function send(){
    const t=$("input").value.trim();
    if(!t || streaming) return;
    vscode.postMessage({type:"ask", text:t});
    $("input").value=""; autoGrow();
  }

  function autoGrow(){ const i=$("input"); i.style.height="auto"; i.style.height=Math.min(i.scrollHeight,120)+"px"; }

  $("input").addEventListener("input", autoGrow);
  $("input").addEventListener("keydown", e => { if(e.key==="Enter" && !e.shiftKey){ e.preventDefault(); send(); } });
  $("send").onclick = () => { if(streaming) vscode.postMessage({type:"stop"}); else send(); };
  $("clear").onclick = () => { if(streaming) return; vscode.postMessage({type:"clear"}); };
  $("sug").addEventListener("click", e => { const b=e.target.closest("button[data-q]"); if(b){ $("input").value=b.dataset.q; send(); } });

  window.addEventListener("message", e => {
    const m=e.data;
    if(m.type==="meta") setMeta(m);
    else if(m.type==="user") addUser(m.text);
    else if(m.type==="start") startStream();
    else if(m.type==="reasoning") onReasoning(m.text);
    else if(m.type==="delta") onDelta(m.text);
    else if(m.type==="done") endStream(m.aborted);
    else if(m.type==="error") { failStream(m.text); }
    else if(m.type==="needKey") { failStream("需要配置 API Key"); showWarn("还没配置 API Key。<a id='setkey'>配置 Key</a>"); }
    else if(m.type==="cleared") { log.innerHTML=""; showEmpty(); }
    else if(m.type==="inserted") { toast(m.fromFence ? ("已插入正文 "+m.chars+" 字 · 说明没带进去") : ("已插入 "+m.chars+" 字")); }
  });

  function showEmpty(){
    if(log.children.length) return;
    const d=document.createElement("div"); d.className="empty";
    d.innerHTML='<div class="t">和 Novel Copilot 聊聊这本书</div>设定、情节、人物状态、想怎么写——它只根据你稿子里的内容回答，不编造。';
    log.appendChild(d);
  }
  showEmpty();

  // 极简 markdown（无外部库，避免 CSP 依赖）。
  // 反引号一律写成 \\x60：模板字面量里裸反引号会终止外层模板，
  // \\x60 输出字面 \\x60，注入 HTML 后在 JS 正则里正好是反引号。
  window.__md = function(src){
    let s = esc(src);
    s = s.replace(/\\x60\\x60\\x60([a-z]*)\\n?([\\s\\S]*?)\\x60\\x60\\x60/g, (m,l,c)=>"<pre><code>"+c+"</code></pre>");
    s = s.replace(/\\x60([^\\x60]+)\\x60/g, "<code>$1</code>");
    s = s.replace(/\\*\\*([^*]+)\\*\\*/g, "<b>$1</b>");
    s = s.replace(/(?<![*/])\\*([^*]+)\\*(?![*/])/g, "<i>$1</i>");
    s = s.replace(/^#{1,6}\\s+(.+)$/gm, "<b>$1</b>");
    // 段落：按空行切
    return s.split(/\\n{2,}/).map(b=>{
      if(/^<pre>/.test(b)) return b;
      if(/(<ul>|<ol>)/.test(b)) return b;
      return "<p>"+b.replace(/\\n/g,"<br>")+"</p>";
    }).join("");
  };

  vscode.postMessage({type:"ready"});
</script>
</body></html>`;
}
