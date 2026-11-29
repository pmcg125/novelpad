/**
 * 聊天面板的纯逻辑（不依赖 vscode，可单测）。
 *
 * 为什么单独拆出来：这里出错的后果是**静默的**——插入「成功」了，
 * 但混进稿子的是对话腔（「这么起手试试」「小提醒：…」），作者可能
 * 写到第三章才发现。这类问题不抛异常，只能靠断言住。
 */

export interface Insertable {
  /** 可以放进稿子的正文 */
  body: string;
  /** 是否来自代码块（true = 已剔除块外的说明） */
  fromFence: boolean;
}

/**
 * 从聊天回答里提取「可以插进稿子的正文」。
 *
 * 聊天是交谈：作者问「帮我写一段」，模型会先说一句「这么起手试试」，
 * 再给正文，末尾再加「小提醒：压着写」。整段插进去，那些建议就变成
 * 稿子的一部分——违背「正文里不能混进对话腔」的底线。
 *
 * 规则：
 *   - 回答里有 ``` 围栏 → 只取围栏内最长的一块（模型可能给多个示例，
 *     正文是最完整的那个）
 *   - 没有围栏 → 整段返回。此时作者多半是让 AI 润色一段现成文字，
 *     整段就是要的；也可能模型没按格式来，不能因此拒绝插入
 *     （拒绝比多插一句说明更烦人）
 *   - 围栏存在但内容为空 → 退回整段（同上，宁可多插也别丢内容）
 */
export function extractInsertable(text: string): Insertable {
  const raw = text ?? "";
  const fences = [...raw.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
  if (!fences.length) return { body: raw.trim(), fromFence: false };

  const best = fences.reduce((a, b) => (b.length > a.length ? b : a), "");
  const body = best.trim();
  if (!body) return { body: raw.trim(), fromFence: false };
  return { body, fromFence: true };
}

/**
 * 判断一条聊天回答里有没有「可插进稿子的正文」。
 * 用于决定「插入正文」按钮是否显示/可用。
 *
 * 说明：目前规则是有内容就可插，但留成函数是为了以后能收紧
 * （比如纯设定问答的回答不该出现插入按钮）。
 */
export function hasInsertable(text: string): boolean {
  return extractInsertable(text).body.length > 0;
}

/**
 * 把插入位置挪出 frontmatter。
 *
 * 打开章节时 YAML 头的 `---` 与第一个键之间就有光标位；用户在聊天里点
 * 「插入正文」，文字会插进 `title:` 和 `order:` 中间，把稿件写坏——
 * 而且 frontmatter 坏了以后章节解析会整个失败，看起来像「文件丢了」。
 * 实测踩过：插入的段落夹在 `title:` 和 `order:` 之间。
 *
 * 规则：位置落在前两个 `---` 之间（含边界）时，挪到第二个 `---` 之后。
 */
export function safeInsertPosition(docText: string, line: number): number {
  const lines = docText.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return line; // 没有 frontmatter

  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]!.trim() === "---") { close = i; break; }
  }
  if (close < 0) return line; // 未闭合（正在编辑），不动
  if (line > close) return line; // 已在正文里
  return close + 1; // 落在 frontmatter 内或恰在结束线上 → 挪到其下一行
}
