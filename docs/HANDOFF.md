# 交接说明

> **给接手的人（或新会话的 AI）看。** 读完这一份 + `STATUS.md` 就能开始
> 干活，不需要翻对话历史。
>
> 维护规则：**每个工作环节结束时更新**，尤其是「正在做什么」和「下一步」。
> 这部分最容易因上下文压缩而丢失。

**最后更新**：2026-11-29 00:20

---

## 零、当前工作区状态

**本轮（右侧 Copilot 聊天面板）改动尚未提交**，按用户「暂不推送」惯例留在本地。

HEAD 是 `6395226`（docs：真机实测 + 撤销书房误判）。在它之上，工作区有未提交改动：

- 新增：`packages/extension/src/copilot/chat.ts`、`shell/scripts/verify-chat-html.mjs`
- 改动：core（`llm/provider.ts` 接口、`copilot/prompts.ts` 加 `buildChatMessages`、测试）、
  extension（`copilot/index.ts`、`views/graph.ts`、`package.json`）、CI（`shell-build.yml`）、
  文档（STATUS / LESSONS / INDEX / HANDOFF）

提交会动 `packages/**` 与 `.github/**`，推送会触发 Shell Build。要不要推、
要不要先关 `on: push` 触发器，由用户决定。

### 上一批未推送提交（仍未推）

`161542b`（文档落地机制）、`203b52c`（CodeGraph 索引）、`6395226`（界面实测）
都只在本地。`161542b` 起就动了 `shell/**`，推送即触发 35 分钟构建。

---

## 一、本轮做完的事（右侧 Copilot 聊天面板）

把「界面上看不出有 AI」这个最大缺口补上了。详见 `STATUS.md` §3.2.1。

- **形态**：右侧常驻 Webview 面板（`ViewColumn.Beside`）。1.85 扩展 API 不认
  `secondaryBar`，无法放进真正的右侧辅助栏，这是当前基线唯一可行方案。
- **流式 + 推理可见**：把 `streamEvents` 提到 `LLMProvider` 接口，气泡实时显示
  「✎ 在想」批注。
- **接地**：复用 `assembleContext` + `collectFacts`，无依据答「设定里没提到」。
- **采纳进分账**：「插入正文」走 `editor.edit` + `version.markAI`，与续写一致。
- **入口**：`Ctrl+Alt+C`、右键 2 项、命令 4 条；图谱「问 Copilot」改为带角色名
  调起（顺手修了上轮查出的「丢名字」缺口）。
- **验证**：真产物 + CDP 截图确认渲染；ready 握手测试 `hasHandshake: true`；
  新守卫 `verify-chat-html.mjs` 已接 CI；core 427 / extension 207 全绿。


---

## 二、立刻能接上的下一步

### 待验证（P0）

**`8d6926e` 的主题默认值改动没有在真编译产物上验证过。**

本地验证过的是「手工改运行时的 `workbench.desktop.main.js`」，
真实构建里补丁在 gulp 之前应用，效果应该一样，但没跑过。

验证方法：

```bash
# 1. 重新触发构建（或等下次功能提交）
gh workflow run shell-build.yml --repo pmcg125/NovelPad

# 2. 构建完成后下载产物
gh run download <run-id> -n NovelPad-windows -D ./ci-artifact

# 3. 解压后跑首启动验收
node shell/scripts/verify-first-run.mjs <解压目录>/resources/app --expect zh-cn

# 4. 关键：确认首帧就是夜墨，没有蓝色阶段
#    用 trace-theme-timeline 那套连续采样思路，每 400ms 读一次
```

### 待修（P0）

**~~书房 webview 的 DOM 是空的~~ —— 已撤销，是误判。**

书房一直正常。上一轮读到空内容是因为**测错了 iframe 层级**：VS Code 的
webview 是双层 iframe，`/json/list` 里 `type: "iframe"` 的 target 是外层
host 页，真正的用户 HTML 在内层 `#active-frame` 里。

实测（2026-11-28 23:20，真产物 + 示例作品）：书房渲染出 190 字文本、
6 个按钮、进度环、章节列表，`acquireVsCodeApi` 是 `function`。
详见 `LESSONS.md` #14（已改写为「测量失误」）。

### 已完成（2026-11-29）：Copilot 真模型联调

**M3 Copilot 已真机跑通**，不再是 mock。测试地址 `127.0.0.1:8788/v1`，
key `11223344`，模型 `deepseek-v4.1-flash`。

跑通的链路：流式（reasoning + content 分离）→ 多轮 → 设定接地 →
401 报错 → 插入正文（只取代码块）→ AI 分账（`origin.kind=ai`）。

过程中修了两个真 bug（都记进 LESSONS）：

1. **#25** 点聊天面板时 `activeTextEditor` 变 undefined → 「插入正文」失效。
   改为提前记住最后一个编辑器 + 光标位置。
2. **#26** 插入时把 AI 的对话腔（「这么起手试试」「小提醒：…」）写进稿子。
   改为提示词要求正文放进代码块 + 插入时只取围栏内容。
   顺带修了「光标在 frontmatter 里导致写坏 YAML 头」。

### 待做（P0）：RAG 与决策仍无凭据

`M4 RAG` / `决策` 仍是 `✅*`——需要 DashScope 的 `workspaceId`，本机没有。
`novelpad.rag.apiKey` 可以填，但 `workspaceId` 缺省是 `""`，会拼出
`https://.cn-beijing.maas...` 这种无效 URL（LESSONS §3.4.1 第 1 条）。

最省事的路径：拿到 workspaceId 后跑
`NOVLEPAD_EMBED_TEST=1 NOVLEPAD_DECISION_TEST=1 node ...e2e.mjs`。
没有的话，先做「缺 workspaceId 时给出明确提示」——不依赖凭据就能验。

细表见 `STATUS.md` §3.4.1。剩余三个接线缺口（第 4 个已修）：

1. `workspaceId` 缺省 `""` → Rerank 静默降级、决策报错难懂
2. Provider / Reranker 是 `??=` 缓存 → 改配置要重载窗口
3. `rag.apiKey` 明文存 settings（Copilot 走 SecretStorage）

### 待做（P1，功能主线）

按用户提过的优先级：

1. **PDF 导出**（M9 里唯一有明确用户价值、且纯本地不依赖重编壳）
2. **PLAN-UI 的 6 项验收**（多半是补验证动作，成本低）

---

## 三、环境与工具

### 本机特殊之处

| 项 | 说明 |
|---|---|
| **PowerShell** | 会破坏 UTF-8、不认 `\` 续行、转义符是反引号。改文件用编辑工具 |
| **产物位置** | `C:\Users\Administrator\AppData\Local\Temp\opencode\np-run\VSCode-win32-x64\` |
| **示例作品** | `C:\Users\Administrator\AppData\Local\Temp\opencode\np-book`（`examples/cannian` 的副本） |
| **无 7z/zip** | 无法本地复现打包，只能靠 CI |
| **vitest** | 需要 `--pool=forks --poolOptions.forks.singleFork=true` |
| **core 全量测试** | 约 225 秒 |

### 验证产物用的工具

临时脚本在 `C:\Users\Administrator\AppData\Local\Temp\opencode\`，重要的几个：

| 脚本 | 用途 |
|---|---|
| `verify-first-run.mjs`（**已进仓库**） | 首启动验收 9 项 |
| `trace-theme-timeline.mjs` | 连续采样主题，查闪帧 |
| `probe-theme-defaults.mjs` | 在产物里定位 `ThemeSettingDefaults` |
| `persist-patch.mjs` | 给本地产物持久打补丁（测完要还原） |

---

## 四、现在不能做的事

| 事项 | 原因 |
|---|---|
| 依赖 CI 快速反馈 | 用户要求暂停 CI 省时间。改了 `shell/**` 或 `packages/extension/**` 仍会自动触发，需要时手动取消 |
| 本地复现打包 | 没有 7z/zip |
| linux/macos 构建 | 本期明确不做 |

---

## 五、最近的关键决策（避免推翻重来）

| 决策 | 理由 | 别改成什么 |
|---|---|---|
| 主题默认值改 `ThemeSettingDefaults` | 编译期生效，不依赖扩展激活 | 不要退回「只靠扩展运行时写 settings」 |
| 不删上游主题 | 用户明确要求「只设最高优先级，不删其他」 | 不要为了「去蓝色」删 `theme-defaults` |
| HC 主题不动 | 可达性功能，不能用产品视觉覆盖 | |
| 语言包随包内置 | 否则首启动英文 | 不要改成「让用户自己去市场装」 |
| 信任机制默认关闭 | 稿件不是可执行代码；不关则扩展不激活 | |
| 补丁由脚本生成 | 手写 hunk 头必错 | 不要手改 `.patch` 文件 |

---

## 六、文档地图

```
AGENTS.md              AI 代理工作流程（全局约定在 ~/.config/opencode/AGENTS.md）
docs/INDEX.md          ← 所有文档的入口，找不到东西先看这个
docs/STATUS.md         现在做到哪一步（快照，只写现状）
docs/LESSONS.md        踩过的坑（26 条，#14「书房空白」已撤销为误判）
docs/HANDOFF.md        本文件
docs/PLAN.md           产品计划与里程碑
docs/PLAN-UI.md        界面设计
docs/PLAN-VERSIONING.md 版本管理设计
docs/DESIGN.md         视觉规范
```

---

## 七、交接检查清单

接手时按顺序确认：

- [ ] 读 `docs/STATUS.md` 的「当前状态」
- [ ] 读本文件的「正在做什么」和「下一步」
- [ ] 读 `docs/LESSONS.md` 的索引，尤其「静默失效」与「测量失误」两类
      （#14 书房「DOM 空」实为测错 iframe 层级、#23 嵌在模板字面量里的 JS
      tsc 查不出——这两个是「我读不到 ≠ 它不存在」的典型）
- [ ] `git log --oneline -10` 看最近做了什么
- [ ] `git status` 确认工作区状态（**用户自己的改动不要动**，见 STATUS.md §6.1）
- [ ] 跑一遍全量守卫确认基线是绿的：
      `node shell/scripts/check-gate.mjs` 等（清单见 `docs/INDEX.md` §三）
