/**
 * 纯逻辑单测：命令辅助函数、树视图节点构造
 */
import { describe, expect, it } from "vitest";
import { toId, chapterTemplate, characterTemplate } from "./templates.js";
import { parseChapterString } from "@novelpad/core";

describe("toId", () => {
  it("英文转小写连字符", () => expect(toId("Lin Wan")).toBe("lin-wan"));
  it("中文保留原名", () => expect(toId("林晚")).toBe("林晚"));
  it("去除首尾连字符", () => expect(toId("--A B--")).toBe("a-b"));
});

describe("chapterTemplate", () => {
  it("生成 frontmatter + 标题", () => {
    const s = chapterTemplate({ order: 3, title: "第三章 来信", volume: "卷一" });
    expect(s.startsWith("---\n")).toBe(true);
    expect(s).toContain('title: "第三章 来信"');
    expect(s).toContain("order: 3");
    expect(s).toContain('volume: "卷一"');
    expect(s).toContain("status: draft");
    expect(s.endsWith("# 第三章 来信\n\n")).toBe(true);
  });
  it("无 volume 时不输出该行", () => {
    expect(chapterTemplate({ order: 1, title: "第一章" })).not.toContain("volume:");
  });
  it.each(["第一章: 来信", "#开场", "true", '她说 "你好"', "含\\反斜线"])(
    "特殊标题可以在实际章节解析器中往返 %s",
    (title) => {
      const source = chapterTemplate({ order: 1, title, volume: "卷一: 开端", pov: "#角色" });
      const chapter = parseChapterString(source, { relativePath: "chapters/001.md" });
      expect(chapter.frontmatter).toMatchObject({ title, volume: "卷一: 开端", pov: "#角色" });
    },
  );
});

describe("characterTemplate", () => {
  it("含 role", () => {
    const s = characterTemplate({ name: "林晚", role: "protagonist" });
    expect(s).toContain('name: "林晚"');
    expect(s).toContain("role: protagonist");
    expect(s).toContain("relations: []");
  });
  it("无 role", () => {
    expect(characterTemplate({ name: "沈默" })).not.toContain("role:");
  });
});
