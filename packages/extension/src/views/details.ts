import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { readCharacterFields, reviseChapter, reviseCharacter, type Chapter, type Entity, type CharacterFields } from "@novelpad/core";
import type { ProjectStore } from "../store";
import { characterTemplate } from "../templates";
import { ROLES, suggestedFileName, writeCharacter } from "../features/create-character";
import { BODY, failure, openDocument, readSource, replaceSource, sameFile, type Manuscripts } from "../features/manuscript";

type Target = { chapter: Chapter } | { character?: Entity; draft?: string };

export class Details implements vscode.Disposable {
  private panels = new Map<string, vscode.WebviewPanel>();

  constructor(private store: ProjectStore, private manuscripts: Manuscripts) {}

  async open(target: Target) {
    const project = this.store.project;
    if (!project) return void vscode.window.showWarningMessage("请先打开一部作品。");
    const chapter = "chapter" in target ? target.chapter : undefined;
    const entity = "character" in target ? target.character : undefined;
    const draft = "draft" in target ? target.draft : undefined;
    const file = (chapter ?? entity)?.path;
    const key = file ?? (draft ? "draft" : "new");
    const existing = this.panels.get(key);
    if (existing) return existing.reveal();
    const editor = file && openDocument(file, BODY);
    if (editor && editor.isDirty && !await editor.save()) return;
    if (file && openDocument(file, "file")?.isDirty) return void vscode.window.showWarningMessage("请先保存原文件的修改。");
    let source = draft ?? "";
    let fields;
    try {
      if (file) source = readSource(file);
      fields = chapter ? chapter.frontmatter : source ? readCharacterFields(source) : {};
    } catch (e) {
      const action = await vscode.window.showWarningMessage(failure(e), ...(file ? ["查看原文件"] : []));
      if (action && file) await vscode.window.showTextDocument(vscode.Uri.file(file));
      return;
    }
    const label = chapter ? "章节属性" : entity ? entity.name + " · 角色卡" : "新建角色卡";
    const panel = vscode.window.createWebviewPanel("novelpad.details", label, vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [],
    });
    this.panels.set(key, panel);
    panel.onDidDispose(() => this.panels.delete(key));
    panel.webview.html = form({ fields, roles: ROLES, chapter: !!chapter, existing: !!file,
      people: project.entities.filter(e => e.kind === "character" && e.path !== file).map(e => e.name) });
    let busy = false;
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (busy) return;
      if (msg.type === "cancel") return panel.dispose();
      if (msg.type === "raw" && file) return vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
      if (msg.type !== "save") return;
      busy = true;
      try {
        if (this.store.project?.root !== project.root) throw new Error("作品已切换，请重新打开。");
        if (chapter) {
          const next = reviseChapter(source, chapter.frontmatter.title, msg.fields);
          this.manuscripts.updatePrefix(chapter, source, next, msg.fields.title.trim());
        } else {
          const data: CharacterFields = msg.fields;
          const name = data.name.trim();
          if (!name) throw new Error("请输入角色名。");
          const original = source || characterTemplate({ name });
          const next = reviseCharacter(original, data);
          const fresh = readCharacterFields(next);
          const names = [fresh.name, ...fresh.aliases].map(n => n.toLowerCase());
          const other = this.store.project.entities.find(e => e.kind === "character" && e.path !== file &&
            [e.name, ...(e.aliases ?? [])].some(n => names.includes(n.toLowerCase())));
          if (other) throw new Error("姓名或别称与「" + other.name + "」重复，请修改后保存。");
          if (file) replaceSource(file, source, next);
          else {
            const dir = vscode.Uri.joinPath(vscode.Uri.file(project.root), "characters");
            const saved = await writeCharacter(dir, msg.id.trim() || suggestedFileName(name), next);
            if (!saved) throw new Error("该文件名已存在，请展开文件选项并更换名称。");
          }
        }
        await this.store.refresh();
        panel.dispose();
        vscode.window.setStatusBarMessage(chapter ? "章节属性已保存" : "角色卡已保存", 3000);
      } catch (e) {
        busy = false;
        void panel.webview.postMessage({ error: failure(e) });
      }
    });
  }

  chapter(file?: string) {
    const path = file ?? vscode.window.activeTextEditor?.document.uri.fsPath;
    const chapter = this.store.project?.chapters.find(c => path && sameFile(c.path, path));
    if (chapter) return this.open({ chapter });
    void vscode.window.showInformationMessage("请先打开一章正文。");
  }

  dispose() {
    for (const panel of this.panels.values()) panel.dispose();
  }
}

function form(data: {fields: unknown; chapter: boolean; existing: boolean; roles: typeof ROLES; people: string[]}) {
  const nonce = randomBytes(18).toString("base64");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
*{box-sizing:border-box}
body{max-width:760px;margin:auto;padding:clamp(16px,5vw,48px);line-height:1.6;color:var(--vscode-foreground)}
h1{font:600 26px/1.35 "LXGW WenKai","KaiTi",serif;margin:0 0 24px}
h2{font-size:15px;margin:0}
form,section,label{display:grid;min-width:0;gap:7px}
form,section{gap:18px}
label,summary{font-size:13px}
input,select,textarea,button{width:100%;min-width:0;padding:9px 12px;border:1px solid var(--vscode-input-border,var(--vscode-panel-border));border-radius:5px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);font:inherit}
input,textarea{font-size:15px}
textarea{resize:vertical;min-height:84px;line-height:1.65}
button,summary{cursor:pointer}
button{width:auto;color:var(--vscode-foreground);background:transparent}
button:hover{background:var(--vscode-list-hoverBackground);border-color:var(--vscode-focusBorder)}
.primary{color:var(--vscode-button-foreground);background:var(--vscode-button-background);font-weight:600}
.primary:hover{background:var(--vscode-button-hoverBackground)}
:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px}
.row{padding:14px 0;border-top:1px solid var(--vscode-panel-border);display:grid;gap:10px}
.row button{justify-self:end}
.bar,footer{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap}
footer{justify-content:flex-end;position:sticky;bottom:0;padding:14px 0;background:var(--vscode-editor-background);border-top:1px solid var(--vscode-panel-border)}
#raw{margin-right:auto}
#notice{color:var(--vscode-errorForeground);width:100%;overflow-wrap:anywhere}
#notice:empty,[hidden]{display:none}
small,summary{color:var(--vscode-descriptionForeground)}
</style></head>
<body><h1>${data.chapter ? "章节属性" : data.existing ? "角色卡" : "新建角色卡"}</h1>
<form id="details">
${data.chapter ? `
<label>章名<input id="title" required maxlength="200"></label>
<div class="pair"><label>所属卷<input id="volume" placeholder="可留空"></label>
<label>写作状态<select id="status"><option value="draft">初稿</option><option value="revision">修改中</option><option value="final">已定稿</option></select></label></div>
<small>修改章名会同步更新同名的正文标题，文件名和章节顺序保持不变。</small>` : `
<div class="pair"><label>姓名<input id="name" required maxlength="100" placeholder="角色的名字"></label>
<label>角色定位<select id="role"></select></label></div>
<label>别称<input id="aliases" placeholder="多个别称用顿号分隔"></label>
${data.existing ? "<small>改名后，原名会保留为别称，方便旧章节继续引用。</small>" : ""}
<label>简介<textarea id="summary" rows="3" placeholder="这个人是谁？最想得到什么？"></textarea></label>
<section><div class="bar"><h2>人物关系</h2><button id="add" type="button">添加关系</button></div>
<datalist id="people"></datalist><div id="relations"></div></section>
${data.existing ? "" : '<details id="fileOptions"><summary>文件选项</summary><label>角色卡文件名<input id="filename" placeholder="留空时按姓名生成"></label></details>'}`}
<footer><div role="alert" id="notice"></div>
${data.existing ? '<button id="raw" type="button">查看原文件</button>' : ""}
<button type="button" id="cancel">取消</button><button type="submit" class="primary" id="save">保存${data.chapter ? "章节属性" : "角色卡"}</button></footer>
</form>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi(), $=id=>document.getElementById(id);
const data=${JSON.stringify(data).replace(/</g,"\\u003c")};
const values=data.fields;
function relation(r={}){
  const row=document.createElement("div");
  row.className="row";
  row.innerHTML='<div class="pair"><label>关系对象<input required list="people" class="target"></label><label>关系名称<input required class="type" placeholder="如 师徒"></label></div><label>备注<input class="note"></label><button type="button">移除关系</button>';
  row.original=r.index;
  for(const key of ["target","type","note"]) row.querySelector("."+key).value=r[key]||"";
  row.querySelector("button").onclick=()=>row.remove();
  $("relations").append(row);
  return row;
}
if(!data.chapter){
  for(const item of data.roles) $("role").add(new Option(item.label,item.role||""));
  if(values.role&&!data.roles.some(r=>r.role===values.role)) $("role").add(new Option("保留原定位",values.role));
  for(const name of data.people) $("people").append(new Option(name,name));
  $("aliases").value=(values.aliases||[]).join("、");
  (values.relations||[]).forEach(relation);
  $("add").onclick=()=>relation().querySelector("input").focus();
}
for (const key of data.chapter?["title","volume","status"]:["name","role","summary"]) $(key).value=values[key]||"";
$("cancel").onclick=()=>vscode.postMessage({type:"cancel"});
if($("raw")) $("raw").onclick=()=>vscode.postMessage({type:"raw"});
$("details").onsubmit=e=>{
  e.preventDefault();
  const fields={};
  for(const key of data.chapter?["title","volume","status"]:["name","role","summary"]) fields[key]=$(key).value.trim();
  if(!data.chapter){
    fields.aliases=$("aliases").value===(values.aliases||[]).join("、") ? values.aliases||[] : $("aliases").value.split(/[、,，]/).map(s=>s.trim()).filter(Boolean);
    fields.relations=[...$("relations").children].map(row=>({index:row.original,target:row.querySelector(".target").value,type:row.querySelector(".type").value,note:row.querySelector(".note").value}));
  }
  $("save").disabled=true;
  vscode.postMessage({type:"save",fields,id:$("filename")?.value||""});
};
window.addEventListener("message",e=>{$("notice").textContent=e.data.error;$("save").disabled=false;if(e.data.error.includes("文件名")&&$("fileOptions"))$("fileOptions").open=true;});
window.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key==="s"){e.preventDefault();if(!$("save").disabled)$("details").requestSubmit()}});
$(data.chapter?"title":"name").focus();
</script></body></html>`;
}
