import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { readCharacterFields, reviseChapter, reviseCharacter, splitManuscript } from "./manuscript.js";

describe("只编辑正文", () => {
  const title = "初见";
  const old = "\uFEFF---\r\ntitle: 初见\r\norder: 4\r\nextra: [a, b] # 保留\r\n---\r\n\r\n# 初见\r\n\r\n第一句\r\n# 题记\r\n";
  it("原样拼回 BOM、换行与自定义字段", () => {
    const { prefix, body } = splitManuscript(old, title);
    expect(body).toBe("第一句\r\n# 题记\r\n");
    expect(prefix + body).toBe(old);
  });
  it("修改属性保留注释、特殊字符及正文", () => {
    const name = "重逢: $& # 记";
    const next = reviseChapter(old, title, { title: name, volume: "卷二", status: "revision" });
    const data = splitManuscript(next, name);
    expect(parse(data.yaml)).toMatchObject({ title: name, order: 4, extra: ["a", "b"], status: "revision", volume: "卷二" });
    expect(data.yaml).toContain("# 保留");
    expect(data.body).toBe(splitManuscript(old, title).body);
    expect(next).not.toMatch(/(?<!\r)\n/);
  });
  it("不误折叠正文内的分隔线或不同标题", () => {
    const text = "序言\n---\n题记\n---\n";
    expect(splitManuscript(text, title).body).toBe(text);
    expect(splitManuscript(old, "另一个标题").body).toContain("# 初见");
  });
  it("无原属性时添加属性，空标题和损坏文件拒绝写入", () => {
    const fields = { title, volume: "", status: "draft" } as const;
    expect(splitManuscript(reviseChapter("正文", title, fields), title).body).toBe("正文");
    expect(() => reviseChapter(old, title, { ...fields, title: " " })).toThrow();
    expect(() => reviseChapter("---\nbad: [\n---\n正文", title, fields)).toThrow();
  });
});

describe("角色卡保留旧引用", () => {
  const source = "name: 温言\naliases: [阿言]\nrole: protagonist\nattrs: {年龄: 24}\nrelations:\n  - {target: 林晚, type: 同门, category: friend, note: 旧识}\n";
  it("改名、改关系保留分类和未知属性", () => {
    const data = readCharacterFields(source);
    data.name = "温衍";
    data.relations[0].note = "重逢";
    const saved = reviseCharacter(source, data);
    expect(parse(saved)).toMatchObject({ role: "protagonist", aliases: ["阿言", "温言"], attrs: { 年龄: 24 },
      relations: [{ target: "林晚", type: "同门", category: "friend", note: "重逢" }] });
    expect(readCharacterFields(saved).role).toBe("protagonist");
  });
  it("旧版 alias 和 with 可继续编辑", () => {
    const old = source.replace("aliases", "alias").replace("target:", "with:");
    const data = readCharacterFields(old);
    data.aliases.push("温兄");
    data.relations[0].target = "沈默";
    expect(parse(reviseCharacter(old, data))).toMatchObject({ alias: ["阿言", "温兄"], relations: [{ with: "沈默" }] });
  });
  it("内容异常或伪造下标时不重写原卡", () => {
    expect(() => readCharacterFields("name: 晚\nsummary: {正文: 摘要}")).toThrow();
    const data = readCharacterFields(source);
    data.relations[0].index = 3;
    expect(() => reviseCharacter(source, data)).toThrow();
    expect(() => reviseCharacter(source, { ...data, name: " " })).toThrow();
  });
});
