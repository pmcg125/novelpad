/**
 * Novel git —— 版本管理内核（M8）。
 *
 * 「Novel git」是这个模块对外的产品名。作者不需要知道 git 是什么，
 * 他只需要「存一版」「回到昨天」「这条是 AI 写的」这些动作。
 *
 *   repo.ts      与 git 对话（execFile，无依赖）
 *   layout.ts    ref 命名空间与仓库布局
 *   snapshot.ts  三类快照的建/读/清理 + 本地索引
 *   diff.ts      段落级 + 字级 diff
 *   annotate.ts  批注锚定与四级退让
 *   annotations-store.ts  批注落盘（.novelpad/annotations.jsonl）
 *   merge.ts     章节级合并（分工合写，不做文本自动合并）
 *   branch.ts    支线分支 / worktree 的 git 层
 *   ai.ts        AI 分账（只删 AI 写进来的段落）
 *   remote.ts    托管：推送 / 拉取 / 远端管理
 */
export * from "./repo.js";
export * from "./layout.js";
export * from "./snapshot.js";
export * from "./diff.js";
export * from "./annotate.js";
export * from "./annotations-store.js";
export * from "./merge.js";
export * from "./branch.js";
export * from "./ai.js";
export * from "./remote.js";