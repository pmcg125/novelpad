import { describe, expect, it, vi } from "vitest";
import type { ProjectStore } from "../store";

const mock = vi.hoisted(() => ({
  create: vi.fn(),
  warn: vi.fn(),
  register: vi.fn(),
}));

vi.mock("vscode", () => ({
  commands: { registerCommand: mock.register },
  window: { createWebviewPanel: mock.create, showWarningMessage: mock.warn },
  ViewColumn: { Active: -1 },
  Disposable: { from: (...items: { dispose(): void }[]) => ({ dispose: () => items.forEach((item) => item.dispose()) }) },
}));

import { registerWordStats } from "./word-stats";

function setup(project?: unknown) {
  vi.clearAllMocks();
  const unsubscribe = vi.fn();
  const onDidChange = vi.fn((_update: (book: unknown) => void) => ({ dispose: unsubscribe }));
  const onDidDispose = vi.fn();
  const view = { webview: { html: "" }, reveal: vi.fn(), onDidDispose, dispose: () => onDidDispose.mock.calls[0][0]() };
  mock.create.mockReturnValue(view);
  mock.register.mockReturnValue({ dispose: vi.fn() });
  const registration = registerWordStats({ project, onDidChange } as unknown as ProjectStore);
  return { view, open: mock.register.mock.calls[0][1], onDidChange, unsubscribe, registration };
}

describe("字数明细", () => {
  it("显示中文状态与分组小计，书名和章名不作为 HTML 解析", () => {
    const { view, open } = setup({
      config: { title: "春<秋>&" },
      chapters: [
        { frontmatter: { title: "<img>", status: "draft" }, wordCount: 1234 },
        { frontmatter: { title: "二" }, wordCount: 2 },
        { frontmatter: { title: "三", status: "revision" }, wordCount: 3 },
        { frontmatter: { title: "四", status: "final" }, wordCount: 4 },
      ],
    });
    open();
    const html = view.webview.html;
    for (const part of ["春&lt;秋&gt;&amp;", "&lt;img&gt;", "全书 1,243 字 · 共 4 章", "初稿 1,236 字", "修改中 3 字", "已定稿 4 字", "<table"]) {
      expect(html).toContain(part);
    }
    expect(html).not.toMatch(/<img>|draft|revision|final|\|---/);
  });

  it("重复点击复用同一页，书稿更新时刷新，关闭时解除订阅", () => {
    const { open, view, onDidChange, unsubscribe, registration } = setup({ config: { title: "新书" }, chapters: [] });
    open();
    open();
    expect(mock.create).toHaveBeenCalledOnce();
    expect(view.reveal).toHaveBeenCalledOnce();
    expect(view.webview.html).toContain("写下第一章后");
    onDidChange.mock.calls[0][0]({ config: { title: "新书" }, chapters: [{ frontmatter: { title: "一" }, wordCount: 10 }] });
    expect(view.webview.html).toContain("全书 10 字 · 共 1 章");
    registration.dispose();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("没有打开作品时只提示一次", () => {
    setup().open();
    expect(mock.warn).toHaveBeenCalledWith("请先打开一个作品");
    expect(mock.create).not.toHaveBeenCalled();
  });
});
