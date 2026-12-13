import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { characterTemplate } from "../templates";

export const ROLES = [
  { label: "主角", role: "protagonist" },
  { label: "反派", role: "antagonist" },
  { label: "配角", role: "supporting" },
  { label: "次要角色", role: "minor" },
  { label: "稍后填写", role: undefined },
];

export function validFileName(name: string): boolean {
  return Boolean(name) && name.length <= 100 && !/[\\/:*?"<>|\x00-\x1f]/.test(name)
    && !/[. ]$/.test(name) && !/^\.{1,2}$/.test(name)
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

export function suggestedFileName(name: string): string {
  let base = Array.from(name.normalize("NFC").trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").replace(/[. ]+$/g, ""))
    .slice(0, 90).join("");
  if (!validFileName(base)) base = "角色";
  return base;
}

export async function characterNames(dir: vscode.Uri): Promise<Set<string>> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(dir);
    return new Set(entries.filter(([name]) => /\.ya?ml$/i.test(name)).map(([name]) => name.replace(/\.ya?ml$/i, "").toLocaleLowerCase()));
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") return new Set();
    throw error;
  }
}

export async function createCharacter(root: vscode.Uri): Promise<void> {
  const name = (await vscode.window.showInputBox({
    prompt: "角色叫什么名字？",
    validateInput: (value) => value.trim() ? undefined : "请输入角色名",
  }))?.trim();
  if (!name) return;

  const role = await vscode.window.showQuickPick(ROLES, { placeHolder: "这个角色在故事中的定位" });
  if (!role) return;

  const dir = vscode.Uri.joinPath(root, "characters");
  const existing = await characterNames(dir);
  const base = suggestedFileName(name);
  let suggested = base;
  for (let suffix = 2; existing.has(suggested.toLocaleLowerCase()); suffix++) suggested = `${base}-${suffix}`;

  const id = await vscode.window.showInputBox({
    prompt: "角色卡文件名已自动生成，可以直接确认或修改",
    value: suggested,
    validateInput: (value) => {
      if (!validFileName(value)) return "请输入有效的文件名，不要使用斜杠、冒号等特殊字符";
      return existing.has(value.toLocaleLowerCase()) ? "已有同名角色卡，请换一个文件名" : undefined;
    },
  });
  if (!id || !validFileName(id)) return;

  const uri = await writeCharacter(dir, id, characterTemplate({ name, role: role.role }));
  if (uri) await vscode.window.showTextDocument(uri);
}

export async function writeCharacter(dir: vscode.Uri, id: string, yaml: string): Promise<vscode.Uri | undefined> {
  if (!validFileName(id)) throw new Error("请填写有效的角色卡文件名。");
  await vscode.workspace.fs.createDirectory(dir);
  if ((await characterNames(dir)).has(id.toLocaleLowerCase())) {
    void vscode.window.showWarningMessage(`已有同名角色卡「${id}」，请换一个文件名`);
    return;
  }

  const uri = vscode.Uri.joinPath(dir, `${id}.yaml`);
  const temporary = vscode.Uri.joinPath(dir, `.novelpad-${randomUUID()}.tmp`);
  try {
    await vscode.workspace.fs.writeFile(temporary, Buffer.from(yaml, "utf8"));
    await vscode.workspace.fs.rename(temporary, uri, { overwrite: false });
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileExists") {
      void vscode.window.showWarningMessage(`已有同名角色卡「${id}」，请换一个文件名`);
      return;
    }
    throw error;
  } finally {
    try { await vscode.workspace.fs.delete(temporary); } catch { /* 文件已移动或尚未创建 */ }
  }
  return uri;
}
