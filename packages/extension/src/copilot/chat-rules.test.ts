/**
 * 插入正文的文本提取单测。
 *
 * 这一类错误全都不抛异常：插入「成功」，但稿子里混进了对话腔，
 * 或者反过来把正文丢掉了。作者可能写很久才发现。所以每条都要断言住。
 */
import { describe, expect, it } from "vitest";
import { extractInsertable, hasInsertable, safeInsertPosition } from "./chat-rules.js";

describe("extractInsertable", () => {
  it("有围栏时只取围栏内容，剔除块外的说明", () => {
    const answer = [
      "这么起手试试，你回头自己顺进第一章里——",
      "",
      "```",
      "门轴响了一声，很轻，像被人用肩膀顶开的。",
      "沈默侧身进来，伞没有收。",
      "```",
      "",
      "**小提醒**：压着写，读者才愿意往后翻。",
    ].join("\n");
    const r = extractInsertable(answer);
    expect(r.fromFence).toBe(true);
    expect(r.body).toBe("门轴响了一声，很轻，像被人用肩膀顶开的。\n沈默侧身进来，伞没有收。");
    // 关键：两条建议都不能出现在正文里
    expect(r.body).not.toContain("这么起手试试");
    expect(r.body).not.toContain("小提醒");
    expect(r.body).not.toContain("压着写");
  });

  it("没有围栏时整段返回（润色场景）", () => {
    const answer = "她把伞靠在门边，水顺着伞骨往下淌。";
    const r = extractInsertable(answer);
    expect(r.fromFence).toBe(false);
    expect(r.body).toBe(answer);
  });

  it("多个围栏时取最长的一块", () => {
    const answer = [
      "方案一：",
      "```",
      "短句。",
      "```",
      "方案二（更推荐）：",
      "```",
      "门轴先响了一声，很轻。沈默侧身进来，伞没有收，水顺着骨子往下淌。",
      "```",
    ].join("\n");
    const r = extractInsertable(answer);
    expect(r.fromFence).toBe(true);
    expect(r.body).toContain("门轴先响了一声");
    expect(r.body).not.toBe("短句。");
  });

  it("围栏带语言标记也能取", () => {
    const answer = "```markdown\n雨还没停。\n```";
    expect(extractInsertable(answer).body).toBe("雨还没停。");
  });

  it("围栏内容为空时退回整段，不丢内容", () => {
    const answer = "```\n\n```";
    const r = extractInsertable(answer);
    expect(r.fromFence).toBe(false);
    // 宁可把围栏符号带进去，也不能返回空串让作者以为插入坏了
    expect(r.body.length).toBeGreaterThan(0);
  });

  it("空输入返回空 body，不抛错", () => {
    expect(extractInsertable("").body).toBe("");
    expect(extractInsertable("   \n  ").body).toBe("");
  });

  it("首尾空白被去掉", () => {
    const answer = "```\n\n  正文前后有空格  \n\n```";
    expect(extractInsertable(answer).body).toBe("正文前后有空格");
  });

  it("纯对话（无正文）不强求：整段返回，由作者判断", () => {
    const answer = "设定里没提到林晚此刻在哪里。";
    const r = extractInsertable(answer);
    expect(r.fromFence).toBe(false);
    expect(r.body).toBe(answer);
  });
});

describe("hasInsertable", () => {
  it("有内容就可插", () => {
    expect(hasInsertable("一段正文")).toBe(true);
    expect(hasInsertable("```\n正文\n```")).toBe(true);
  });
  it("空白不可插", () => {
    expect(hasInsertable("")).toBe(false);
    expect(hasInsertable("  \n ")).toBe(false);
  });
});

describe("safeInsertPosition", () => {
  const doc = ["---", "title: 第一章 雨夜", "order: 1", "---", "", "# 第一章", "正文…"].join("\n");

  it("光标在第 0 行（--- 上）→ 挪到 frontmatter 之后", () => {
    expect(safeInsertPosition(doc, 0)).toBe(4);
  });

  it("光标在 frontmatter 中间 → 挪到其后", () => {
    expect(safeInsertPosition(doc, 1)).toBe(4);
    expect(safeInsertPosition(doc, 2)).toBe(4);
  });

  it("光标恰在结束线上 → 挪到其后", () => {
    expect(safeInsertPosition(doc, 3)).toBe(4);
  });

  it("光标已在正文里 → 原样返回", () => {
    expect(safeInsertPosition(doc, 4)).toBe(4);
    expect(safeInsertPosition(doc, 6)).toBe(6);
  });

  it("没有 frontmatter 的文件 → 原样返回", () => {
    const plain = "# 标题\n正文";
    expect(safeInsertPosition(plain, 0)).toBe(0);
    expect(safeInsertPosition(plain, 1)).toBe(1);
  });

  it("frontmatter 未闭合时不乱动（文件正在编辑）", () => {
    const broken = ["---", "title: xx"].join("\n");
    expect(safeInsertPosition(broken, 1)).toBe(1);
  });

  it("CRLF 行尾也能识别", () => {
    const crlf = "---\r\ntitle: xx\r\n---\r\n正文";
    expect(safeInsertPosition(crlf, 1)).toBe(3);
  });
});
