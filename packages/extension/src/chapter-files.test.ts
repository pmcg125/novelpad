import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadProject } from "@novelpad/core";
import { availableChapterOrder, writeNewChapter } from "./chapter-files.js";

describe("新建章节文件", () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it("跳过无法解析的已有文件，创建空缺序号", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "novelpad-chapter-"));
    roots.push(root);
    await writeFile(path.join(root, "001.md"), "无法解析: 保留原稿: 原文");
    await writeFile(path.join(root, "002.MD"), "第二章");
    const order = await availableChapterOrder(root, 1);
    expect(order).toBe(3);
    await writeNewChapter(path.join(root, "003.md"), "新章节");
    expect(await readFile(path.join(root, "001.md"), "utf8")).toBe("无法解析: 保留原稿: 原文");
    expect(await readFile(path.join(root, "003.md"), "utf8")).toBe("新章节");
  });

  it("检查后出现同名文件时拒绝覆盖", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "novelpad-chapter-"));
    roots.push(root);
    expect(await availableChapterOrder(root, 1)).toBe(1);
    const file = path.join(root, "001.md");
    await writeFile(file, "先到的稿件");
    await expect(writeNewChapter(file, "新稿件")).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(file, "utf8")).toBe("先到的稿件");
  });

  it("扫描跳过无效 frontmatter 时也保留原稿", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "novelpad-chapter-"));
    roots.push(root);
    const dir = path.join(root, "chapters");
    await mkdir(dir);
    const file = path.join(dir, "001.md");
    const manuscript = "---\ntitle: 第一章: 来信\norder: 1\n---\n\n原稿";
    await writeFile(file, manuscript);
    expect(loadProject({ root }).chapters).toHaveLength(0);
    expect(await availableChapterOrder(dir, 1)).toBe(2);
    await writeNewChapter(path.join(dir, "002.md"), "新稿");
    expect(await readFile(file, "utf8")).toBe(manuscript);
  });

  it("可为尚不存在的章节目录创建文件", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "novelpad-chapter-"));
    roots.push(root);
    const dir = path.join(root, "chapters");
    expect(await availableChapterOrder(dir, 1)).toBe(1);
    await writeNewChapter(path.join(dir, "001.md"), "新章节");
    expect(await readFile(path.join(dir, "001.md"), "utf8")).toBe("新章节");
  });
});
