import * as vscode from "vscode";
import type { Project } from "@novelpad/core";
import type { ProjectStore } from "../store";
import { chapterStatusLabel } from "./chapters";

export function registerWordStats(store: ProjectStore): vscode.Disposable {
  let panel: vscode.WebviewPanel | undefined;
  const command = vscode.commands.registerCommand("novelpad.stats", () => {
    if (!store.project) return void vscode.window.showWarningMessage("请先打开一个作品");
    if (panel) return panel.reveal();
    const view = vscode.window.createWebviewPanel("novelpad.stats", "字数明细", vscode.ViewColumn.Active, {
      localResourceRoots: [],
    });
    panel = view;
    view.webview.html = render(store.project);
    const updates = store.onDidChange((project) => {
      if (!project) return view.dispose();
      const html = render(project);
      if (view.webview.html !== html) view.webview.html = html;
    });
    view.onDidDispose(() => {
      updates.dispose();
      panel = undefined;
    });
  });
  return vscode.Disposable.from(command, { dispose: () => panel?.dispose() });
}

function render(project: Project): string {
  const text = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const number = (value: number) => value.toLocaleString("zh-CN");
  let total = 0;
  const byStatus = new Map<string, number>();
  const rows = project.chapters.map(({ frontmatter, wordCount }) => {
    const status = chapterStatusLabel(frontmatter.status);
    total += wordCount;
    byStatus.set(status, (byStatus.get(status) ?? 0) + wordCount);
    return `<tr><th scope="row">${text(frontmatter.title)}</th><td>${number(wordCount)}</td><td>${status}</td></tr>`;
  });
  const summary = [...byStatus].map(([label, count]) => `<span>${label} ${number(count)} 字</span>`).join("");
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
body { max-width: 760px; margin: auto; padding: 32px 20px; font-variant-numeric: tabular-nums; }
h1 { font-size: 1.4em; font-weight: 600; overflow-wrap: anywhere; }
p { display: flex; flex-wrap: wrap; gap: 6px 24px; color: var(--vscode-descriptionForeground); }
strong { color: var(--vscode-foreground); }
table { width: 100%; margin-top: 24px; border-collapse: collapse; }
th, td { padding: 10px 6px; border-bottom: 1px solid var(--vscode-panel-border); text-align: left; }
tbody th { font-weight: normal; overflow-wrap: anywhere; }
td, thead th:not(:first-child) { white-space: nowrap; text-align: right; }
tbody tr:hover { background: var(--vscode-list-hoverBackground); }
</style></head><body>
<h1>《${text(project.config.title)}》</h1>
<p><strong>全书 ${number(total)} 字 · 共 ${number(rows.length)} 章</strong></p>
${rows.length ? `<p>${summary}</p><table aria-label="各章字数"><thead><tr><th>章节</th><th>字数</th><th>状态</th></tr></thead>
<tbody>${rows.join("")}</tbody></table>` : "<p>写下第一章后，这里会显示各章字数和写作进度。</p>"}
</body></html>`;
}
