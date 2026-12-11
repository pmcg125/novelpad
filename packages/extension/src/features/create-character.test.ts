import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  inputs: [] as (string | undefined)[],
  pick: undefined as { label: string; role?: string } | undefined,
  inputOptions: [] as { value?: string; validateInput?: (value: string) => string | undefined }[],
  roleLabels: [] as string[],
  warning: vi.fn(),
  show: vi.fn(),
  onRename: undefined as (() => void) | undefined,
}));

vi.mock("vscode", () => {
  class FileSystemError extends Error {
    constructor(public code: string) { super(code); }
  }
  const uri = (path: string) => ({ fsPath: path, path });
  return {
    FileSystemError,
    Uri: { joinPath: (parent: { path: string }, ...parts: string[]) => uri([parent.path, ...parts].join("/")) },
    window: {
      showInputBox: vi.fn(async (options) => { mock.inputOptions.push(options); return mock.inputs.shift(); }),
      showQuickPick: vi.fn(async (items: { label: string }[]) => { mock.roleLabels = items.map((item) => item.label); return mock.pick; }),
      showWarningMessage: mock.warning,
      showTextDocument: mock.show,
    },
    workspace: { fs: {
      readDirectory: async (dir: { path: string }) => [...mock.files.keys()]
        .filter((name) => name.startsWith(`${dir.path}/`))
        .map((name) => [name.slice(dir.path.length + 1), 1]),
      createDirectory: async () => {},
      writeFile: async (file: { path: string }, content: Uint8Array) => { mock.files.set(file.path, content); },
      rename: async (from: { path: string }, to: { path: string }, options: { overwrite: boolean }) => {
        mock.onRename?.();
        if (!options.overwrite && mock.files.has(to.path)) throw new FileSystemError("FileExists");
        mock.files.set(to.path, mock.files.get(from.path)!);
        mock.files.delete(from.path);
      },
      delete: async (file: { path: string }) => { mock.files.delete(file.path); },
    } },
  };
});

import { createCharacter } from "./create-character";

describe("角色创建", () => {
  beforeEach(() => {
    mock.files.clear();
    mock.inputs.length = 0;
    mock.inputOptions.length = 0;
    mock.roleLabels.length = 0;
    mock.pick = { label: "主角", role: "protagonist" };
    mock.onRename = undefined;
    mock.warning.mockClear();
    mock.show.mockClear();
  });

  const root = { path: "/book" } as never;

  it("使用中文定位创建安全编码的角色卡", async () => {
    mock.inputs.push("林: 晚", "林- 晚");
    await createCharacter(root);
    const text = Buffer.from(mock.files.get("/book/characters/林- 晚.yaml")!).toString();
    expect(text).toContain('name: "林: 晚"');
    expect(text).toContain("role: protagonist");
    expect(mock.roleLabels).toEqual(["主角", "反派", "配角", "次要角色", "稍后填写"]);
    expect(mock.inputOptions[1].value).toBe("林- 晚");
    expect(mock.show).toHaveBeenCalledOnce();
  });

  it("已有同名 yaml 或 yml 时自动推荐新文件名", async () => {
    mock.files.set("/book/characters/林晚.yml", Buffer.from("原角色卡"));
    mock.inputs.push("林晚", "林晚-2");
    await createCharacter(root);
    expect(mock.inputOptions[1].value).toBe("林晚-2");
    expect(mock.inputOptions[1].validateInput?.("林晚")).toContain("已有同名");
    expect(Buffer.from(mock.files.get("/book/characters/林晚.yml")!).toString()).toBe("原角色卡");
    expect(mock.files.has("/book/characters/林晚-2.yaml")).toBe(true);
  });

  it("取消角色定位时不创建文件", async () => {
    mock.inputs.push("林晚");
    mock.pick = undefined;
    await createCharacter(root);
    expect(mock.files.size).toBe(0);
    expect(mock.show).not.toHaveBeenCalled();
  });

  it("可暂不选择定位，非法文件名和 Windows 保留名不能通过校验", async () => {
    mock.inputs.push("角色", "角色");
    mock.pick = { label: "稍后填写", role: undefined };
    await createCharacter(root);
    const text = Buffer.from(mock.files.get("/book/characters/角色.yaml")!).toString();
    expect(text).not.toContain("role:");
    expect(mock.inputOptions[1].validateInput?.("../其他文件")).toBeTruthy();
    expect(mock.inputOptions[1].validateInput?.("CON")).toBeTruthy();
    expect(mock.inputOptions[1].validateInput?.("自定义角色")).toBeUndefined();
  });

  it("写入时出现同名文件也不覆盖，并清理临时文件", async () => {
    mock.inputs.push("林晚", "林晚");
    mock.onRename = () => mock.files.set("/book/characters/林晚.yaml", Buffer.from("并发写入"));
    await createCharacter(root);
    expect([...mock.files.keys()]).toEqual(["/book/characters/林晚.yaml"]);
    expect(Buffer.from(mock.files.get("/book/characters/林晚.yaml")!).toString()).toBe("并发写入");
    expect(mock.warning).toHaveBeenCalledOnce();
    expect(mock.show).not.toHaveBeenCalled();
  });
});
