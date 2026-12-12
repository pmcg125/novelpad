# 交接说明

> 2026-12-11 CI：运行 47659256676 的 `patch-check` 获取上游 `src/main.js` 时遇到 HTTP 429。校验改从 CI 已检出的上游 Git HEAD 读取原始文件，保留补丁重放与语义校验。[CI 48745634485](https://github.com/pmcg125/novelpad/actions/runs/48745634485) 在提交 `8dbb7e4` 全部通过，Windows 整包已验收。

> 2026-12-11：章节元数据安全序列化，创建章节时跳过已有文件并独占写入；角色创建使用中文定位及可编辑的文件名建议，并保护同名角色卡。隔离 Windows 整包通过作品目录切换和保留 `.gitignore`、特殊标题和旧稿保护、角色创建和重名保护验收；章节与角色输入框由测试驱动。真实书房界面选择 BGE，从 HF 镜像下载后自动建立索引，点击取消时旧索引逐字节不变。构建工作树 `pnpm build`、`pnpm typecheck`、扩展 272 项测试和 core Embedding 14 项测试通过，外部服务相关 2 项跳过。本地推理引擎首次启动过程中取消索引会在启动返回后生效。

> **给接手的人（或新会话的 AI）看。** 读完这一份 + `STATUS.md` 就能开始
> 干活，不需要翻对话历史。
>
> 维护规则：**每个工作环节结束时更新**，尤其是「正在做什么」和「下一步」。
> 这部分最容易因上下文压缩而丢失。

**最后更新**：2026-12-11
**代码基线**：写作界面打磨接在本地 `codex/startup-theme-build@d8edbc7` 后。更早的 `main@75071af` 与远端构建分支原基线 `3b01285` 文件树相同，历史不同。

**本地 main 的凭据历史**：`cf993ce` 曾记录疑似真实 API 凭据。当前文件已清理，
该提交仍在本地 `main` 的历史中。在处理凭据和历史前，提交交付从现有构建分支接续。

**当前进展（2026-12-03）**：已将 `novelpad-c860211.patch` 三方应用并手工合并 4 个冲突文件。core 与扩展构建、扩展类型检查和相关用例通过。用与 Git blob 匹配的 25 个官方 VS Code 1.85.0 文件重放了 002–009 全部 8 个壳补丁。隔离的 12 月 2 日试用壳加载新扩展后，已实测从正文打开书房、跳章后关闭书房、保存最近章节，以及打开 Copilot 入口。本地 HTTP SSE 已验证响应读取期间可取消和超时。提交 `0fb48bc` 已构建为 [Windows 试用包](https://github.com/pmcg125/novelpad/actions/runs/47134714544/artifacts/15738503728)。

**写作界面打磨**：续写首屏、正文栏宽、侧栏原文和两套主题可读性已实现。书房续写按作品和章节记录光标与可见首行，普通章入口继续采用原有定位。字数状态栏常驻本章字数，悬停后可见本章与全书字数，点击打开明细。65 条书房、聊天和版式测试、主题守卫、构建和扩展类型检查通过。隔离的 12 月 2 日 Windows 试用壳加载新扩展后，连续中文实测每行 40 字，关闭重启后仍恢复原光标和可见首行，Copilot 用本地 SSE 模型夹具完成问答，打开对应角色原文后能把焦点还给原编辑器，双主题输入提示计算样式正确。Edge 测了 245px 宽的聊天面板。新版整包首帧、稿件菜单和书房布局已通过 CI 真机验收，Copilot 右侧的位置仍待在新整包中单独确认。

**本地模型**：默认 Qwen3-Embedding-0.6B 和 Qwen3.5-0.8B，BGE-small-zh-v1.5 保留在向量列表。三款 `Q4_K_M` 已在 Windows CPU 上使用真实权重验证。两款 Qwen 的魔搭与 HF 镜像指向相同 SHA-256，BGE 由 HF 镜像下载。`.github/workflows/shell-build.yml` 在上游原生壳缓存恢复或生成后加入 llama.cpp，ZIP 体检拒绝随包携带 GGUF。下次 Windows CI 验收新整包时须覆盖书房模型入口。

隔离试用壳的 Electron 扩展宿主加载本次扩展，实际调用索引命令，依次验证待下载、待建立、索引就绪，以及第二次建立复用向量。单独打出的 VSIX 也已检查归档清单，没有 GGUF 条目。

---

## 零、三十秒速览

```
项目        NovelPad —— 基于 VS Code 1.85 源码定制的「作家 IDE」
范围        Windows MVP
代码        84 个实现文件 / 667 KB，31 个测试文件
测试        extension 235 passed；core 纯逻辑 107 passed
守卫        16 个守卫 + 4 个自检，本地 12/12 全绿
产物        Windows 壳已构建过一次（NovelPad.exe 155.8 MB）
状态        功能面 ~85%，可交付度 ~70%
```

上表是旧版开发时的快照。当前可试用的是 12 月 2 日的 Windows 包，新一轮构建见第三节。

---

## 一、现在最该知道的三件事

### 1. Windows 交付从构建分支接续

构建分支的基线不含 `cf993ce`。它与当前本地 `main` 基线的文件树一致，提交时只收录
本轮变更。推送构建分支后，在该分支上手动触发 `Shell Build`，选择 `win32` 和
`gulpBuild=true`。推送到构建分支本身不会触发 Windows 构建。

构建分支的 VS Code 1.85.0 Windows 试用路径将 `NOVELPAD_SKIP_CORE_MANGLE` 设为 `1`，复用上游 PR 编译选项，保留 TypeScript 类型检查、NLS、资源打包、真实窗口验收和 ZIP 体检。其他分支、发行标签、其他平台和上游版本使用标准编译。壳缓存仅在上游提交、真实构建输入和编译模式均匹配时复用，缓存命中后仍嵌入本次提交生成的扩展和中文语言包。

[CI 47134714544](https://github.com/pmcg125/novelpad/actions/runs/47134714544) 冷构建通过，Windows job 从上次的 47 分 05 秒降到 14 分 05 秒，Gulp 从 36 分 34 秒降到 5 分 23 秒。GitHub 缓存接口核实已保存约 124 MB 的原生壳与约 638 MB 的 Yarn 下载缓存。下一次扩展代码更新时，查看原生壳的缓存命中记录与实际热构建耗时。

### 2. Windows 试用包的版本

12 月 2 日的包已验证继续写作和导出。12 月 3 日合入的稿件菜单、侧栏问答和全页书房需要新壳构建。

2026-12-01 已补齐原生窗口、启动画面和工作台的初始配色。在隔离的 Windows 壳副本
改运行时文件，停用扩展入口代码后分别模拟深色和浅色，三阶段采样均为对应的
夜墨或宣纸。显式选择 `Default Dark Modern` 的配置也保留。完整构建时补丁在 Gulp
之前应用。下一次 Windows CI 需要用真实产物运行更新后的首启动验收。
本机隔离壳的首启动验收 11/11 通过。将启动背景单独改回 `#1f1f1f` 时，只有首屏
配色这一项报错，最终夜墨主题仍通过。

### 3. 这台机器的进程创建极慢（影响测试，不影响产品）

实测（2026-11-30）：

```
git --version      中位 204ms      cmd /c echo      132ms
node --version     中位 132ms      写 1MB 文件        5ms
```

**任何 exe 的 spawn 都要 130-200ms**，而磁盘 IO 只有 5ms。这是环境层面的
（Defender 实时扫描特征），导致：

- `merge.test.ts`（60 例真实 git）耗时 **359 秒**
- `branch.test.ts`（26 例）**196 秒**
- vitest 默认 `testTimeout` 是 **5 秒**（`vitest.config.ts` 没配）
- → 超时 → `afterEach` 的 `rmSync` 被打断 → `EPERM`

**结论：这不是产品缺陷。** 已用干净 HEAD 验证过同样失败。

**两个待办的修复**（都还没做）：
1. `packages/core/vitest.config.ts` 加 `testTimeout: 30_000`（真实 git 用例）
2. 清理函数加重试（`EPERM` → 改名后删）

对照：历史上 core 全量约 225 秒，现在单文件就要 359 秒，环境恶化了 10 倍。

---

## 二、已完成且**真机验证过**的

这些不是「代码写完了」，是**真的跑起来看过**。

| 项 | 证据 |
|---|---|
| 书房（启动页） | 190 字文本、6 按钮、进度环、章节列表、`acquireVsCodeApi: function` |
| 关系云图 | 11 节点 / 15 关系，五种节点类型，真机渲染 |
| 剧情发展链 | 泳道图正常 |
| 时间线 | 面板标题带 Novel git，空状态正常 |
| 首启动 | 中文 8/8 菜单、主题 `#201f1c`、无信任弹窗、语言包生效 |
| 皮肤 | 图标字体 `codicon`、正文栏宽 900px |
| **Copilot 聊天** | 流式 reasoning 182 字 + content 120 字，首字 926ms |
| **小说家口吻** | 「**作者**在问林晚…我得按设定事实说」——无「用户」 |
| **接地** | 「设定里没写，别急着替她补全」 |
| **插入正文** | 只取代码块，剔除「小提醒」等对话腔，避开 frontmatter |
| **AI 分账** | 插入后快照 `origin.kind=ai`、`model=deepseek-v4.1-flash` |
| **RAG** | 189 块 / 40781 tokens；rerank 把「那封信的来历」从第 3 提到第 1 |
| **决策模型** | `tension 0.9999`；故意 OOC 抓出 2 条诊断（0.99 / 1.00） |

### 联调连接参数

```
本地 LLM 网关   http://127.0.0.1:8788/v1   key: [已移除]   模型: deepseek-v4.1-flash
百炼（DashScope）key: [已移除]
业务空间        llm-t6m8ulzq9jo8zss2   region: cn-beijing
```

百炼 Key 已改为存 `SecretStorage`（真机验证：`settings.json` 无明文、
`state.vscdb` 有键名但值加密）。

---

## 三、下一步（按优先级）

### P0：构建并验收本轮合并的壳补丁

新补丁增加了稿件菜单、写作窗格恢复和铺满编辑区的书房。推送构建分支后，手动触发一次完整 Windows 壳构建，检查 `verify-first-run.mjs` 的稿件菜单、首帧颜色和书房版式验收结果。

Windows 壳缓存以已检出的上游提交、目标平台、壳补丁、品牌资源、首屏主题输入和构建流程作为键。第一次完整构建填充缓存，下一次相同输入跳过上游安装和 Gulp。首启动验收与 ZIP 体检仍在打包链路中。首次 CI 命中待验证。

12 月 2 日的 Windows 试用包已交付到 `dist/NovelPad-Demo-Windows-x64-2026-12-02-with-sample.zip`。底座来自 GitHub Actions run `46855555253`，包含最新续写入口和扩展 Logo。试用包附有 `demo-novel` 示例与试用说明。已验证整包校验和、内置资源以及隔离环境下的写作流程。

扩展 Logo 可用 `node shell/scripts/gen-icons.mjs --extension` 单独再生成，PNG 随下一次 VSIX 打包交付。

本轮优先打磨书房和章节树。模拟宿主覆盖同序号章节和章节删除回退。隔离 Windows 壳以示例作品依次录入第二章、重启进入夜墨、再重启进入宣纸，两次都检查卡片布局并实际点击「继续写作」打开第二章。

### P1：修测试环境的两个问题

见上文第一节第 3 条。这是本地开发体验问题，不影响产品。

### P1：修复图谱同场边端点

本次用现有 `core/dist` 加载 `examples/demo-novel` 并调用 `buildGraph`：
11 个节点、16 条边中有 1 条同场边的端点不在节点集合里。现有产物 source map
中的图谱源码与当前源码一致。根因是 `packages/core/src/graph/model.ts` 把含
连字符的实体 ID 用同一字符拼接后又拆分；界面效果本次未启动验证。修复时应保留
完整的实体 ID，并检查每条图边的两个端点都存在于节点集合。

### P1：核查 Extension CI 的 artifact 同名风险

`.github/workflows/extension.yml` 的 Windows 与 Ubuntu 矩阵任务都使用
`upload-artifact@v4` 上传名为 `novelpad-vsix` 的产物；该 action 的 v4 版本
不支持多个任务上传到同名 artifact，因此两个任务均运行到上传时可能冲突。
本次没有运行 CI 或检查实际失败日志，需结合具体 CI 运行验证。

### P2：拉齐功能缺口

| 缺口 | 现状 |
|---|---|
| PDF 导出 | 没做（TXT / DOCX 有）。M9 唯一有明确用户价值、且纯本地 |
| Open VSX 发布 | 没做，发布链路未验证 |
| 设定包分享 | 没做，只有设计 |
| `classifyIngest`（素材归类） | core 里有实现和 11 个测试，扩展里没接线 |

### P3：PLAN-UI 的 6 项验收

多半是补验证动作，成本低。

---

## 四、现在**不能**做的事

| 事项 | 原因 |
|---|---|
| 依赖 CI 快速反馈 | 推送才触发，单次 35 分钟 |
| 本地复现打包 | 没有 7z / zip |
| 本地跑 core 全量测试 | 进程创建慢 30 倍，会大面积假失败 |
| linux / macos 构建 | 本期明确不做 |
| 用 `--disable-extensions` 验产物 | 会屏蔽皮肤，且实测在该产物上未生效 |

---

## 五、最近的关键决策（避免推翻重来）

| 决策 | 理由 | 别改成什么 |
|---|---|---|
| 版本系统叫 **Novel git** | 文案有指代、维护者有边界感 | 不要退回「文章版 git」或暴露 ref/commit |
| 主题默认值改 `ThemeSettingDefaults` | 编译期生效，不依赖扩展激活 | 不要退回「只靠扩展运行时写 settings」 |
| 不删上游主题 | 用户明确要求 | 不要为了「去蓝色」删 theme-defaults |
| 百炼 Key 存 SecretStorage | 不进 settings.json、不被 Sync 带走 | 不要改回明文配置 |
| 聊天用 WebviewPanel，不用辅助栏视图 | 1.85 扩展 API 不支持 `secondaryBar`（1.90 才转正） | 不要试图用 `views.location: secondaryBar` |
| 不实现 `@novelpad` Chat Participant | 1.85 无 `chatParticipants` | 不要用 `vscode.lm`（proposed API） |
| 图谱是纯规则，不调 LLM | 零成本、可复现 | 不是缺陷，别「补上」LLM 抽取 |
| 插入正文只取代码块 | 防止对话腔写进稿子（产品底线） | 不要整段插入 |
| 信任机制默认关闭 | 稿件不是可执行代码 | |
| 语言包随包内置 | 否则首启动英文 | 不要改成让用户自己装 |

---

## 六、这台机器的特殊之处

| 项 | 说明 |
|---|---|
| **PowerShell** | 会破坏 UTF-8、不认 `\` 续行、转义符是反引号。改文件用编辑工具 |
| **进程创建慢** | 见第一节第 3 条。任何 exe 130-200ms |
| **产物位置** | `C:\Users\Administrator\AppData\Local\Temp\opencode\np-run\` |
| **示例作品** | `np-demo`（demo-novel）、`np-rag-demo`、`np-rag-book2`（cannian） |
| **无 7z/zip** | 无法本地复现打包 |
| **磁盘** | 约 10.7 GB 可用（已从 9.3 清理到 10.7） |
| **vitest** | 必须 `--pool=forks --poolOptions.forks.singleFork=true` |
| **CDP** | 用 `http.request` + `127.0.0.1`，不要用 `fetch` |

### 真机验证的标准流程

```powershell
# 1. 同步最新扩展到产物
$ext = "...\np-run\VSCode-win32-x64\resources\app\extensions\novelpad"
Copy-Item "packages\extension\dist\extension.js" "$ext\dist\extension.js" -Force
Copy-Item "packages\extension\package.json" "$ext\package.json" -Force

# 2. 启动
$env:NP_APP = "...\np-run\VSCode-win32-x64"
$env:NP_UD = "...\np-<场景>"
$env:NP_BOOK = "...\np-demo"
Start-Process "$env:NP_APP\NovelPad.exe" -ArgumentList $env:NP_BOOK,"--remote-debugging-port=9390","--user-data-dir=$env:NP_UD","--disable-gpu"

# 3. 轮询 CDP 端口 → Page.captureScreenshot
```

**注意**：截图里的「Your NovelPad installation appears to be corrupt」是
**测试产物必然出现**的（手工改过运行时，checksums 对不上）。真实构建不会有。

---

## 七、文档地图

```
AGENTS.md              AI 代理工作流程（全局约定在 ~/.config/opencode/AGENTS.md）
docs/INDEX.md          ← 所有文档的入口，找不到东西先看这个
docs/STATUS.md         现在做到哪一步（快照，只写现状）
docs/LESSONS.md        踩过的坑（28 条）
docs/HANDOFF.md        本文件
docs/PLAN.md           产品计划与里程碑
docs/PLAN-UI.md        界面设计
docs/PLAN-VERSIONING.md Novel git 设计
docs/DESIGN.md         视觉规范
```

---

## 八、交接检查清单

接手时按顺序确认：

- [ ] 读 `docs/STATUS.md` §3（已交付能力）与 §8（技术债）
- [ ] 读本文件的「三十秒速览」和「下一步」
- [ ] 读 `docs/LESSONS.md` 的索引，尤其这两类：
      - **「测量失误」**（#14 书房「DOM 空」实为测错 iframe 层级）
      - **「静默失效」**（#23 模板字面量、#24 守卫盲区、#27 惰性 getter）
- [ ] `git log --oneline -12` 看最近做了什么
- [ ] `git status` 确认工作区（**用户自己的改动不要动**：README、lore.css、preview 图、shot-mockups.mjs）
- [ ] 跑守卫确认基线是绿的：
      `node shell/scripts/check-novel-git.mjs` 等（清单见 `docs/INDEX.md` §三）
- [ ] **不要**在本地跑 core 全量测试（进程创建慢 30 倍，会大面积假失败）

---

## 九、给下一个 AI 的提醒

这个项目踩过的坑里，**一半是「我以为」而不是「我验证」**：

| 我说过 | 实际 |
|---|---|
| 「书房 DOM 是空的」 | 测错了 iframe 层级，书房一直正常 |
| 「`errorBackground` 配好了」 | 不是上游注册 id，真机读出来透明 |
| 「vscode185 被进程占用」 | 我的脚本吞掉了错误，根本没占用 |
| 「审查命令没执行」 | 第一章写得好，真的 0 诊断 |

**判定失败前至少要有两条证据。** 只有一条（尤其只有「我读不到」）时，
先怀疑自己的测量方法。

这条已经写进 `LESSONS.md` #14 和第 22、24 条。
