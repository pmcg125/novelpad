# 交接说明

> **给接手的人（或新会话的 AI）看。** 读完这一份 + `STATUS.md` 就能开始
> 干活，不需要翻对话历史。
>
> 维护规则：**每个工作环节结束时更新**，尤其是「正在做什么」和「下一步」。
> 这部分最容易因上下文压缩而丢失。

**最后更新**：2026-11-28 22:10

---

## 零、未推送的本地提交

**`161542b` 已提交但未推送**（用户明确要求，避免触发 35 分钟的 Shell Build）。

内容：建立文档落地机制（`AGENTS.md` / `docs/INDEX.md` / `docs/LESSONS.md` /
`docs/HANDOFF.md`）+ `check-docs.mjs` 守卫。

推送前请注意：这次动了 `shell/**`，**推送会触发一次 Shell Build**。
如果只想推文档、不想构建，可以先改 `shell-build.yml` 把 `on: push: paths`
去掉，只保留 `workflow_dispatch` 和 `tags`。

**主题默认值修复刚完成，CI 已按用户要求暂停。**

最后一轮做的事：把平台默认主题从蓝色（`Default Dark Modern`）换成
宣纸/夜墨，解决「启动时先蓝后夜墨」的闪帧问题。

代码已提交并推送（`8d6926e`），但**未在真实构建产物上验证**——
用户要求先关掉 CI 节省时间。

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

### 待做（P0，2026-11-28 新查出的）

**三块 AI 功能（Copilot / RAG / 决策）从未对着真模型跑通过一次。**

代码、命令、快捷键、Code Action、AI 分账全都接好了，单测 45 过 9 skip，
但 9 个 skip 全是真实 API 用例，全仓库没有任何跑过它们的记录。也就是说
**「M3/M4/M5 ✅」这个结论只建立在 mock 上**。

细表见 `STATUS.md` §3.4.1。四个接线缺口：

1. `workspaceId` 缺省 `""` → Rerank 静默降级、决策报错难懂
2. Provider / Reranker 是 `??=` 缓存 → 改配置要重载窗口
3. `rag.apiKey` 明文存 settings（Copilot 走 SecretStorage）
4. 图谱「问 Copilot」丢角色名

最省事的验证路径：本机真要三个 key（LLM / DashScope / workspaceId），
填好后跑 `NOVLEPAD_LLM_TEST=1 node packages/extension/scripts/e2e.mjs`，
一次把三块全验了。没有 key 的话，先做「缺 workspaceId 时给出明确提示」
这条——它不依赖任何凭据就能验。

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
docs/LESSONS.md        踩过的坑（22 条，含 1 条未解决）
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
- [ ] 读 `docs/LESSONS.md` 的索引，尤其标「未解决」的
- [ ] `git log --oneline -10` 看最近做了什么
- [ ] `git status` 确认工作区状态（**用户自己的改动不要动**，见 STATUS.md §6.1）
- [ ] 跑一遍全量守卫确认基线是绿的：
      `node shell/scripts/check-gate.mjs` 等（清单见 `docs/INDEX.md` §三）
