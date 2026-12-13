import { isMap, isSeq, parseDocument } from "yaml";
import type { ChapterStatus } from "../types.js";

export function manuscriptHeading(rest: string, title: string): string {
  const h = /^(?:[ \t]*\r?\n)*#[ \t]+([^\r\n]+)(?:\r?\n|$)(?:[ \t]*\r?\n)?/.exec(rest);
  return h && h[1].trim() === title ? h[0] : "";
}

// 正文视图只投影原文件的一部分。普通保存直接拼回原前缀，不重排注释与自定义字段。
export function splitManuscript(text: string, title: string) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const raw = text.slice(bom.length);
  const match = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(raw);
  if (!match || match.index !== 0) return { prefix: bom, yaml: "", heading: "", body: raw };
  const rest = raw.slice(match[0].length);
  const heading = manuscriptHeading(rest, title);
  const prefix = bom + match[0] + heading;
  return { prefix, yaml: match[1], heading, body: text.slice(prefix.length) };
}

function mapping(source: string) {
  const doc = parseDocument(source.trim() ? source : "{}");
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) {
    throw new Error("文件格式需要检查，请先查看原文件。");
  }
  return doc;
}

function serialize(doc: ReturnType<typeof mapping>, original: string): string {
  const result = doc.toString({ lineWidth: 0 });
  if (parseDocument(result).errors.length) throw new Error("无法完整保留原有字段，已停止保存。");
  return original.includes("\r\n") ? result.replace(/\n/g, "\r\n") : result;
}

export interface ChapterDetails { title: string; volume: string; status: ChapterStatus }

export function reviseChapter(text: string, oldTitle: string, fields: ChapterDetails): string {
  const title = fields.title.trim();
  if (!title || /[\r\n]/.test(title + fields.volume) || !["draft", "revision", "final"].includes(fields.status)) {
    throw new Error("请填写章名并选择写作状态。");
  }
  const { yaml, heading, body } = splitManuscript(text, oldTitle);
  const doc = mapping(yaml);
  doc.set("title", title);
  doc.set("status", fields.status);
  if (fields.volume.trim()) doc.set("volume", fields.volume.trim());
  else doc.delete("volume");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  return bom + "---" + eol + serialize(doc, text) + "---" + eol +
    heading.replace(/^(#[ \t]+)[^\r\n]+/m, (_, mark) => mark + title) + body;
}

export interface CardRelation { index?: number; target: string; type: string; note: string }
export interface CharacterFields {
  name: string;
  aliases: string[];
  role: string;
  summary: string;
  relations: CardRelation[];
}

export function readCharacterFields(source: string): CharacterFields {
  const doc = mapping(source);
  const raw = doc.toJS({ maxAliasCount: 50 });
  if (raw && raw.aliases == null && raw.alias != null) raw.aliases = raw.alias;
  if (!raw || typeof raw.name !== "string" ||
      (raw.summary != null && typeof raw.summary !== "string") || (raw.role != null && typeof raw.role !== "string") ||
      (raw.aliases != null && (!Array.isArray(raw.aliases) || raw.aliases.some((s: unknown) => typeof s !== "string"))) ||
      (raw.relations != null && !Array.isArray(raw.relations))) throw new Error("角色卡包含特殊格式，请查看原文件。");
  const relations = (raw.relations ?? []).map((r: any, index: number) => {
    const target = typeof r === "string" ? r : r?.target ?? r?.with;
    if (typeof target !== "string" || (r.type != null && typeof r.type !== "string") || (r.note != null && typeof r.note !== "string")) throw new Error("这条关系缺少对象，请先在原文件中检查。");
    return { index, target, type: r.type ?? "关联", note: r.note ?? "" };
  });
  return { name: raw.name, role: raw.role ?? "", summary: raw.summary ?? "", aliases: raw.aliases ?? [], relations };
}

// 编辑已有关系时按原列表下标保留 category、证据、来源和第三方扩展字段。
export function reviseCharacter(source: string, fields: CharacterFields): string {
  const doc = mapping(source);
  const old = readCharacterFields(source);
  const name = fields.name.trim();
  if (!name || /[\r\n]/.test(name)) throw new Error("请填写角色姓名。");
  const aliases = new Set(fields.aliases.map((s) => s.trim()).filter(Boolean));
  if (name !== old.name) aliases.add(old.name);
  aliases.delete(name);
  doc.set("name", name);
  if (fields.role !== old.role) {
    if (!["", "protagonist", "supporting", "antagonist", "minor"].includes(fields.role)) throw new Error("请选择角色定位。");
    if (fields.role) doc.set("role", fields.role);
    else doc.delete("role");
  }
  if (fields.summary !== old.summary) doc.set("summary", fields.summary);
  if (JSON.stringify([...aliases]) !== JSON.stringify(old.aliases)) doc.set(doc.has("alias") && !doc.has("aliases") ? "alias" : "aliases", [...aliases]);
  const seq = doc.get("relations");
  const used = new Set<number>();
  const items = fields.relations.map((r) => {
    const target = r.target.trim(), type = r.type.trim();
    if (!target || !type) throw new Error("请补全关系对象与关系名称，或移除空行。");
    const i = r.index;
    if (i === undefined) return doc.createNode({ target, type, ...(r.note && { note: r.note }) });
    if (!Number.isInteger(i) || used.has(i) || !old.relations[i] || !isSeq(seq)) throw new Error("关系已变化，请重新打开角色卡。");
    used.add(i);
    const node = seq.items[i];
    const before = old.relations[i];
    if (target === before.target && type === before.type && r.note === before.note) return node;
    if (typeof node === "object" && isMap(node)) {
      if (target !== before.target) node.set(node.has("target") ? "target" : "with", target);
      if (type !== before.type) node.set("type", type);
      if (r.note !== before.note) node.set("note", r.note);
      return node;
    }
    if (typeof node === "object" && node && "value" in node && typeof node.value === "string") {
      return doc.createNode({ target, type, ...(r.note && { note: r.note }) });
    }
    throw new Error("特殊关系请在原文件中编辑。");
  });
  if (isSeq(seq)) seq.items = items;
  else if (items.length) doc.set("relations", items);
  return (source.startsWith("\uFEFF") ? "\uFEFF" : "") + serialize(doc, source);
}
