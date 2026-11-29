/**
 * Novel git —— 与 git 对话的那一层。
 *
 * NovelPad 的版本系统对外就叫 **Novel git**：作者看到的是「存一版」「时间线」，
 * 底下这一层负责把它们翻译成 git 操作。它不是另一个 git 实现，也不是
 * 自制的数据库——用的是系统里的真 git，只是把作者不该看见的部分藏起来。
 *
 * 为什么值得单起一个名字：
 *   - 「版本管理」太抽象，「git」对一个写小说的人是纯噪音，还会让人以为
 *     要自己去敲命令
 *   - 起了名字才能在产品文案里指代它（「Novel git 已经存下了」），
 *     而不是暴露 ref / commit 这些词
 *   - 维护者看代码时，「Novel git」明确表示「这是我们自己的语义层，
 *     和上游 git 的行为不同，不要拿 git 文档直接套」
 *
 * 设计约束（见 docs/PLAN-VERSIONING.md）：
 *   - 不引入 simple-git，直接调 git CLI（体积 + 供应链）
 *   - 自动存档挂在**平行 ref 命名空间**，不污染 git log、不动 HEAD、不动 index 的分支指针
 *   - 全部命令走注入的 exec，测试里可换成假实现，不碰真实仓库
 *
 * 为什么「一个快照一个 ref」而不是「一章一条链」：
 *   链式 ref 想裁掉旧提交只能改写历史（graft / 重新造提交），代价高且危险；
 *   每个快照独立 ref，滚动就只是 `update-ref -d`，被删的提交变不可达，交给 git 回收。
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { repoLayout, toRepoPath } from "./layout.js";

/* ============================================================
 * 命令执行（可注入）
 * ============================================================ */

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type ExecFn = (
  args: readonly string[],
  opts: { cwd: string; timeoutMs?: number; env?: Record<string, string> },
) => Promise<ExecResult>;

/** 默认实现：execFile，带超时，永不抛异常（错误放进返回值） */
export const nodeExec: ExecFn = (args, { cwd, timeoutMs = 20_000, env }) =>
  new Promise((resolve) => {
    const fullEnv = env ? { ...process.env, ...env } : process.env;
    execFile(
      "git",
      args as string[],
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: fullEnv },
      (err, stdout, stderr) => {
        const code = err && typeof (err as { code?: number }).code === "number" ? (err as { code: number }).code : err ? 1 : 0;
        resolve({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      },
    );
  });

/* ============================================================
 * 常量
 * ============================================================ */

export const AUTO_REF_PREFIX = "refs/novelpad/auto/";
export const MILESTONE_REF_PREFIX = "refs/novelpad/milestone/";
export const PUBLISH_REF_PREFIX = "refs/novelpad/publish/";

/** 每个章节保留的自动存档数 */
export const AUTO_KEEP_PER_CHAPTER = 20;

/* ============================================================
 * 仓库检测
 * ============================================================ */

export interface GitAvailability {
  available: boolean;
  version?: string;
}

/** git 是否可用（作者机器可能没装） */
export async function detectGit(exec: ExecFn, cwd: string): Promise<GitAvailability> {
  const r = await exec(["--version"], { cwd, timeoutMs: 5_000 });
  if (r.code !== 0) return { available: false };
  const m = r.stdout.match(/git version (\S+)/);
  return { available: true, version: m?.[1] };
}

/** 作品根是否是 git 仓库（workspace 可能在子目录，所以要向上找） */
export async function isRepo(exec: ExecFn, root: string): Promise<boolean> {
  const r = await exec(["rev-parse", "--show-toplevel"], { cwd: root });
  return r.code === 0 && r.stdout.trim().length > 0;
}

/**
 * 懒初始化：git init + 统一分支名。
 * 已存在仓库时什么都不做。
 */
export async function ensureRepo(exec: ExecFn, root: string): Promise<{ created: boolean; toplevel: string }> {
  const existing = await exec(["rev-parse", "--show-toplevel"], { cwd: root });
  if (existing.code === 0) {
    return { created: false, toplevel: existing.stdout.trim() || root };
  }
  await exec(["init"], { cwd: root });
  // 默认分支名统一成 main，避免作者换机器后看到 master/main 不一致
  await exec(["symbolic-ref", "HEAD", "refs/heads/main"], { cwd: root });
  return { created: true, toplevel: root };
}

/* ============================================================
 * ref 命名
 * ============================================================ */

/** 把任意字符串变成合法的 ref 路径分量 */
export function sanitizeRefComponent(s: string): string {
  return (
    s
      .trim()
      .replace(/[\s~^:?*[\\]+/g, "-")
      .replace(/\.{2,}/g, ".")
      .replace(/^[.-]+|[.-]+$/g, "")
      .replace(/\.lock$/, "")
      .slice(0, 80) || "default"
  );
}

/** 紧凑时间戳，用作 ref 末段，保证同一章节内按名称排序即时间序 */
export function stamp(date: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${p(date.getMilliseconds(), 3)}`;
}

/** 自动存档 ref：refs/novelpad/auto/<章节>/<时间戳> */
export function autoRefName(chapterKey: string, at: Date = new Date()): string {
  return `${AUTO_REF_PREFIX}${sanitizeRefComponent(chapterKey)}/${stamp(at)}`;
}

export function milestoneRefName(id: string): string {
  return MILESTONE_REF_PREFIX + sanitizeRefComponent(id);
}

export function publishRefName(tag: string): string {
  return PUBLISH_REF_PREFIX + sanitizeRefComponent(tag);
}

/* ============================================================
 * 快照
 * ============================================================ */

export interface SnapshotInput {
  /** 提交信息（内部用，不给作者看） */
  message: string;
  /** 要纳入快照的路径（相对仓库根）；空数组 = 全部改动 */
  paths?: readonly string[];
  /** 挂到哪个 ref；不传则只造提交不挂 ref（由调用方决定） */
  ref?: string;
  /** 父提交：默认接 HEAD（里程碑用）；"none" 表示造独立根提交（自动存档用，便于精确裁剪） */
  parent?: string | "none";
  /**
   * 与哪个提交的树做去重比较（不成为父提交）。
   * 自动存档是独立根提交，没有父可比，所以要显式指定「上一版」。
   */
  dedupeAgainst?: string;
  /**
   * 树的基底提交：先读入它的整棵树，再叠加本次 `paths` 的改动。
   *
   * 不传 = 从空树起步，写出的树**只含本次 paths**。这是自动存档要的
   * 语义（一个快照 = 某一章的部分快照，滚动清理时才不会连带别的章节）。
   *
   * 但「在已有分支上追加一次提交」必须传它。否则写出的树只剩本次路径，
   * 分支上其他所有文件会凭空消失——不是「没合并进来」，是**被删掉**。
   * 合并、以及在一条连续历史上追加任何提交，都要传 base。
   */
  base?: string;
}

export interface SnapshotResult {
  ok: boolean;
  commit?: string;
  /** 内容与父提交完全一致，没有产生新提交 */
  empty?: boolean;
  error?: string;
}

/**
 * 创建快照。
 *
 * 用 `commit-tree` 而不是 `commit`：不移动 HEAD、不改分支指针，
 * 作者的分支历史保持干净；我们只在自己管理的 ref 上挂提交。
 */
export async function createSnapshot(exec: ExecFn, root: string, input: SnapshotInput): Promise<SnapshotResult> {
  const paths = input.paths && input.paths.length ? [...input.paths] : ["."];

  // 用**临时索引**暂存，不用作者的真实索引。三个理由：
  //
  // 1. 范围正确：`write-tree` 写出的是整个索引。作品位于仓库子目录时，
  //    真实索引里可能已有仓库其他文件，快照会把它们一起带走
  //    （端到端测试踩到过：快照里凭空多了仓库根的 unrelated.txt）。
  // 2. 不污染作者：往真实索引 `git add` 会改变他的 `git status`，
  //    甚至把半成品塞进他准备提交的内容里。工具不该动用户的暂存区。
  // 3. 可并发：临时索引是独立文件，不会和用户或其他窗口抢 index.lock。
  const tmpIndex = path.join(
    os.tmpdir(),
    `novelpad-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const env = { GIT_INDEX_FILE: tmpIndex };
  const cleanup = () => {
    try {
      fs.rmSync(tmpIndex, { force: true });
    } catch {
      /* 清理失败不影响结果 */
    }
  };

  try {
    // 1) 索引起点。
    //
    // 有 base → 读入它的整棵树，本次 paths 的改动**叠加**在上面。
    // 无 base → 从空树起步，写出的树只含本次 paths（自动存档的部分快照语义）。
    //
    // 这个区别不是细节：在已有分支上追加提交却不带 base，写出的树
    // 只剩本次那几个文件，分支上其余的章节和设定会**从历史里消失**。
    // 实测过：合并一章后，`ls-tree` 只剩合并进来的那一章。
    const reset = input.base
      ? await exec(["read-tree", input.base], { cwd: root, env })
      : await exec(["read-tree", "--empty"], { cwd: root, env });
    if (reset.code !== 0) {
      return { ok: false, error: reset.stderr.trim() || `git read-tree 失败（base=${input.base ?? "(empty)"}）` };
    }

    const add = await exec(["add", "-A", "--", ...paths], { cwd: root, env });
    if (add.code !== 0) return { ok: false, error: add.stderr.trim() || "git add 失败" };

    // 2) 写出树对象
    const tree = await exec(["write-tree"], { cwd: root, env });
    if (tree.code !== 0) return { ok: false, error: tree.stderr.trim() || "git write-tree 失败" };
    return finishSnapshot(exec, root, input, tree.stdout.trim());
  } finally {
    cleanup();
  }
}

/** 造提交对象并挂 ref（与暂存无关的后半段） */
async function finishSnapshot(
  exec: ExecFn,
  root: string,
  input: SnapshotInput,
  treeId: string,
): Promise<SnapshotResult> {
  // 3) 父提交
  let parent: string | undefined;
  if (input.parent !== "none") {
    if (typeof input.parent === "string" && input.parent) {
      const r = await exec(["rev-parse", "--verify", "--quiet", input.parent + "^{commit}"], { cwd: root });
      if (r.code === 0 && r.stdout.trim()) parent = r.stdout.trim();
    } else {
      const h = await exec(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { cwd: root });
      if (h.code === 0 && h.stdout.trim()) parent = h.stdout.trim();
    }
  }

  // 4) 内容与参照提交相同 → 不产生新提交，避免时间线被空快照淹没
  const compareTo = input.dedupeAgainst || parent;
  if (compareTo) {
    const refTree = await exec(["rev-parse", compareTo + "^{tree}"], { cwd: root });
    if (refTree.code === 0 && refTree.stdout.trim() === treeId) {
      return { ok: true, commit: compareTo, empty: true };
    }
  }

  // 5) 造提交对象
  //
  // 身份兜底：`commit-tree` 要求 user.name / user.email，而**小说作者
  // 没配过 git 是常态**——他可能从没用过 git，我们的仓库是静默初始化的。
  // 没有身份时 commit-tree 直接失败，于是每次自动存档都失败，
  // 作者看不到任何提示，30 分钟后时间线还是一片空白。
  //
  // 用环境变量而不是 `-c user.name=...`：
  //   - `-c` 会插在子命令前面，args[0] 变成 "-c"，所有按 args[0]
  //     分派子命令的调用方和测试都会错位；
  //   - 环境变量只影响这一次子进程，同样不污染作者的仓库配置。
  const identity = {
    GIT_AUTHOR_NAME: "NovelPad",
    GIT_AUTHOR_EMAIL: "novelpad@localhost",
    GIT_COMMITTER_NAME: "NovelPad",
    GIT_COMMITTER_EMAIL: "novelpad@localhost",
  };
  const args = ["commit-tree", treeId, "-m", input.message];
  if (parent) args.push("-p", parent);
  const commit = await exec(args, { cwd: root, timeoutMs: 30_000, env: identity });
  if (commit.code !== 0) return { ok: false, error: commit.stderr.trim() || "git commit-tree 失败" };
  const commitId = commit.stdout.trim();

  // 6) 挂 ref
  if (input.ref) {
    const upd = await exec(["update-ref", input.ref, commitId], { cwd: root });
    if (upd.code !== 0) return { ok: false, error: upd.stderr.trim() || "git update-ref 失败" };
  }

  return { ok: true, commit: commitId };
}

/* ============================================================
 * 读取
 * ============================================================ */

export interface RefInfo {
  /** 完整 ref 名 */
  name: string;
  commit: string;
  /** 提交时间 ISO；取不到时为空串 */
  time: string;
  /**
   * 提交信息的主题行（第一行）。
   * 里程碑是 `milestone: <作者写的标签>`——这是索引丢失或换机器时
   * **唯一还能找回标签的地方**（snapshots.json 故意不进 git）。
   */
  subject?: string;
}

/**
 * 列出某个命名空间下的 ref，按提交时间新到旧。
 * 用 for-each-ref 一次取完，避免每个 ref 跑一次 log。
 *
 * 分隔符用 `%1f`（U+001F）：在 for-each-ref 的 --format 里，`%1f` 才是
 * 合法的转义（等价 `%1F`），**`%x1f` 会原样输出成字面量**——实测确认。
 * 提交信息里出现控制字符的现实中概率≈0，主题行更是作者自己打的一行字。
 */
export async function listRefs(exec: ExecFn, root: string, prefix: string): Promise<RefInfo[]> {
  const r = await exec(
    ["for-each-ref", "--format=%(refname)%1f%(objectname)%1f%(creatordate:iso-strict)%1f%(subject)", prefix],
    { cwd: root },
  );
  if (r.code !== 0) return [];
  return r.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "", commit = "", time = "", subject = ""] = line.split("\u001f");
      return { name, commit, time, subject: subject || undefined };
    })
    .filter((x) => x.name)
    .sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : a.name < b.name ? 1 : -1));
}

export interface CommitInfo {
  commit: string;
  time: string;
  message: string;
}

/** 解析 `log --format=%H%x1f%cI%x1f%s%x00` 的输出 */
export function parseLog(stdout: string): CommitInfo[] {
  return stdout
    .split("\u0000")
    .map((s) => s.replace(/^\n+/, ""))
    .filter(Boolean)
    .map((rec) => {
      const [commit, time, ...rest] = rec.split("\u001f");
      return { commit: commit ?? "", time: time ?? "", message: rest.join("\u001f").trim() };
    })
    .filter((c) => c.commit.length > 0);
}

export async function logRef(exec: ExecFn, root: string, ref: string, limit = 50): Promise<CommitInfo[]> {
  const r = await exec(["log", "--format=%H%x1f%cI%x1f%s%x00", "-n", String(limit), ref, "--"], { cwd: root });
  if (r.code !== 0) return [];
  return parseLog(r.stdout);
}

/** 读某个提交里的文件内容；文件不存在返回 undefined */
export async function readFileAt(exec: ExecFn, root: string, commit: string, path: string): Promise<string | undefined> {
  const r = await exec(["show", `${commit}:${path}`], { cwd: root, timeoutMs: 30_000 });
  if (r.code !== 0) return undefined;
  return r.stdout;
}

/**
 * 从提交里读文件，路径相对**作品根**。
 *
 * `<rev>:<path>` 里的 path **永远相对提交树根**，与 cwd 无关。
 * 作品位于仓库子目录时，必须补上仓库前缀才能命中。
 * （与 `createSnapshot` 的 pathspec 相反——那条是相对 cwd，不能再补。）
 *
 * 补错的后果是静默的：git 返回非零，这里返回 undefined，
 * 界面于是显示「两版没有差异」——看起来正常，结果是错的。
 */
export async function readProjectFileAt(
  exec: ExecFn,
  root: string,
  commit: string,
  relFromProject: string,
): Promise<string | undefined> {
  const layout = await repoLayout(exec, root);
  const rel = layout ? toRepoPath(layout, relFromProject) : relFromProject;
  return readFileAt(exec, root, commit, rel);
}

/** 某提交改动了哪些文件（相对仓库根） */
export async function changedFiles(exec: ExecFn, root: string, commit: string): Promise<string[]> {
  const r = await exec(["show", "--pretty=format:", "--name-only", commit], { cwd: root });
  if (r.code !== 0) return [];
  return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/* ============================================================
 * 恢复
 * ============================================================ */

export interface RestoreResult {
  ok: boolean;
  error?: string;
  /** 恢复前自动打的保护快照，作者点错了还能回来 */
  guard?: string;
}

/**
 * 恢复到某提交。**先打保护快照**——这是这套系统的底线。
 */
export async function restoreTo(
  exec: ExecFn,
  root: string,
  commit: string,
  opts: { paths?: readonly string[]; guardRef?: string; guardMessage?: string } = {},
): Promise<RestoreResult> {
  const guard = await createSnapshot(exec, root, {
    message: opts.guardMessage ?? `novelpad: before-restore ${new Date().toISOString()}`,
    ref: opts.guardRef,
    parent: "none",
  });
  if (!guard.ok) return { ok: false, error: guard.error };

  const paths = opts.paths && opts.paths.length ? ["--", ...opts.paths] : [];
  // checkout 只动工作区文件，不动 HEAD
  const r = await exec(["checkout", commit, ...paths], { cwd: root, timeoutMs: 60_000 });
  if (r.code !== 0) return { ok: false, error: r.stderr.trim() || "git checkout 失败", guard: guard.commit };
  return { ok: true, guard: guard.commit };
}

/* ============================================================
 * 滚动清理
 * ============================================================ */

/**
 * 某个章节的自动存档只保留最近 `keep` 个。
 * 返回被删掉的数量。
 */
export async function trimAutoRefs(
  exec: ExecFn,
  root: string,
  chapterKey: string,
  keep = AUTO_KEEP_PER_CHAPTER,
): Promise<number> {
  if (keep < 1) return 0;
  const prefix = `${AUTO_REF_PREFIX}${sanitizeRefComponent(chapterKey)}/`;
  const refs = await listRefs(exec, root, prefix);
  if (refs.length <= keep) return 0;
  let deleted = 0;
  for (const old of refs.slice(keep)) {
    if (await deleteRef(exec, root, old.name)) deleted++;
  }
  return deleted;
}

/** 删除自动存档 ref；里程碑与发布版不允许删 */
export async function deleteRef(exec: ExecFn, root: string, ref: string): Promise<boolean> {
  if (!ref.startsWith(AUTO_REF_PREFIX)) return false;
  const r = await exec(["update-ref", "-d", ref], { cwd: root });
  return r.code === 0;
}

/**
 * ref 是否已存在。
 * 用 `show-ref --verify`：不存在时退出码非 0，属于正常情况，不应当抛。
 */
export async function refExists(exec: ExecFn, root: string, ref: string): Promise<boolean> {
  const r = await exec(["show-ref", "--verify", "--quiet", ref], { cwd: root });
  return r.code === 0;
}

/* ============================================================
 * 主干（作者唯一一条「当前稿子」所在的分支）
 * ============================================================ */

export interface TrunkInfo {
  /** 分支短名，如 `main` */
  name: string;
  /** 完整 ref，如 `refs/heads/main` */
  ref: string;
  /** 顶端提交；分支还没出生时是 undefined */
  tip?: string;
  /** HEAD 指向的分支尚无任何提交——这是新建作品时的常态 */
  unborn: boolean;
}

/**
 * 解析当前分支（主干）。
 *
 * 返回 undefined 表示 **分离 HEAD**（作者自己 `git checkout <sha>` 过）。
 * 那种情况下没有可推进的分支，调用方必须放弃托管而不是硬造一个分支名——
 * 猜错分支名会把稿子推到一个他看不见的分支上。
 */
export async function resolveTrunk(exec: ExecFn, root: string): Promise<TrunkInfo | undefined> {
  const head = await exec(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: root });
  const name = head.code === 0 ? head.stdout.trim() : "";
  if (!name) return undefined;

  const ref = `refs/heads/${name}`;
  const tip = await exec(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd: root });
  const commit = tip.code === 0 ? tip.stdout.trim() : "";
  return commit ? { name, ref, tip: commit, unborn: false } : { name, ref, unborn: true };
}

/**
 * 把 ref 指到某个提交（里程碑为空时补挂，见 snapshot.ts 的说明）。
 */
export async function setRef(exec: ExecFn, root: string, ref: string, commit: string): Promise<boolean> {
  const r = await exec(["update-ref", ref, commit], { cwd: root });
  return r.code === 0;
}

export interface AdvanceResult {
  ok: boolean;
  /**
   * 分支在我们读完之后又被移动了（另一个窗口刚推过 / 作者自己提交过）。
   * 此时**不覆盖**——覆盖会丢掉那边已经存在的提交。
   */
  raced?: boolean;
  error?: string;
}

/**
 * 把主干推进到新提交，并同步索引。
 *
 * 两个必须一起做的动作：
 *
 * 1. `update-ref <ref> <新> <旧>`——带旧值，等于一次乐观锁。
 *    不带旧值时，两个写作窗口同时「存一版」会互相覆盖分支指针，
 *    后写的把先写的提交从历史里摘掉（对象还在，但没人指向它）。
 * 2. `reset --mixed <新> -- .`——**不能省**。分支指针动了而索引没跟上，
 *    `git status` 会把索引里有、新提交里没有的文件全显示成「已删除」，
 *    作者打开源代码管理面板会看到自己整部稿子被删了。
 *    只重置 cwd 下的路径，作品位于仓库子目录时不碰仓库其他文件。
 */
export async function advanceTrunk(
  exec: ExecFn,
  root: string,
  ref: string,
  commit: string,
  expectedOld?: string,
): Promise<AdvanceResult> {
  const args = ["update-ref", ref, commit];
  if (expectedOld) args.push(expectedOld);
  const upd = await exec(args, { cwd: root });
  if (upd.code !== 0) {
    return { ok: false, raced: Boolean(expectedOld), error: upd.stderr.trim() || "git update-ref 失败" };
  }

  const reset = await exec(["reset", "--mixed", commit, "--", "."], { cwd: root });
  if (reset.code !== 0) {
    // 分支已经动了，索引没同步：`git status` 会看起来不对，但稿子本身没事。
    // 报出来，让调用方知道这次不干净。
    return { ok: false, error: reset.stderr.trim() || "推进了版本，但工作区状态没同步（不影响稿子内容）" };
  }
  return { ok: true };
}

/** 全部自动存档（供时间线视图使用） */
export function autoRefs(exec: ExecFn, root: string): Promise<RefInfo[]> {
  return listRefs(exec, root, AUTO_REF_PREFIX);
}

/** 从自动存档 ref 名里取回章节 key */
export function chapterOf(ref: string): string {
  if (!ref.startsWith(AUTO_REF_PREFIX)) return "";
  const rest = ref.slice(AUTO_REF_PREFIX.length);
  const slash = rest.indexOf("/");
  return slash === -1 ? rest : rest.slice(0, slash);
}