# NovelPad 现状

> **2026-12-13 · P0 / P1 本地写作版**　复用中文修正版的 Windows 壳，重建核心与扩展。可运行 `dist/NovelPad-写作版/NovelPad.exe`，归档 `dist/NovelPad-Windows-x64-writing-20261213.zip` 已通过完整性、扁平目录和本地推理引擎检查。全新与模拟升级配置均显示 8/8 中文菜单，首屏为书房。上游低频模块仍有缺译风险。
>
> Windows 副本实测了手动和自动保存、旧稿自定义字段、角色关系和别称、重名保护、首章与 TXT 导出、书架续写、只读后重试、强制退出后恢复保存及外部版本保护。用本机模拟流式服务验证助手开关、历史、插入和停止。离线可写作，取消模型选择保留旧索引。检查了宣纸、夜墨和窄窗的书架、角色表单。未遍历全部页面，重新定位、图片封面、显式英文、真实下载中断与 DOCX 导出仍需复核。
>
> 类型检查通过。核心 453 项通过，9 项跳过，扩展 275 项通过。核心 Git 测试在默认超时下失败，限制并发、延长单项超时后通过。CSS 检查在成品上未发现失效选择器，三个依赖上游 TypeScript 源码的挂载点无法在成品中检查。

> 当前阶段为 Windows 产品打磨。任务顺序与验收标准见 [产品打磨计划](./PLAN-POLISH.md)。

> **2026-12-12 · 中文启动与书房预览**。已复现 `8dbb7e4` 在旧配置下只有 1/8 个中文菜单标签。基于该版 Windows 壳制作的本地修正版已在全新配置和模拟升级配置下实测，均为 8/8，已确认书房两个入口可见并绑定操作。无作品时不主动展开侧栏，打开空作品时章节栏提供“开始写第一章”。示例《雨夜》的字数明细显示中文状态，三章共 1,060 字。扩展 275 项测试、类型检查和 ZIP 体检通过。本轮没有重新运行云端构建。
>
> 中文包补齐 94 个键，覆盖 102 处英文回退。按该版本 `nls.metadata.json` 统计，11,647 处调用仍有 353 处缺少对应中文键，集中在上游聊天、源代码管理、笔记本等模块。这个数字不等于界面上的英文条数。章节与角色原文件中的英文元数据仍可见。

> 2026-12-11 构建校验：[CI 48745634485](https://github.com/pmcg125/novelpad/actions/runs/48745634485) 对提交 `8dbb7e4` 全部通过，耗时 2 分 45 秒。此前 `patch-check` 遇到 HTTP 429，改为使用已检出上游的 Git HEAD 后，云端校验与离线正反例均通过。

> 2026-12-11：章节标题等字段安全写入 YAML，新建章节会跳过同名文件并独占创建；角色创建提供中文定位、自动建议文件名和重名保护。Windows 整包隔离验收通过：创建作品后切换到所选目录并保留已有 `.gitignore`，特殊标题、旧稿和角色卡重名保护正常；书房实际下载 BGE 后自动建索引，界面取消索引后旧索引逐字节不变。章节与角色输入框由测试驱动，模型选择、下载与取消使用真实界面。构建工作树的整仓构建、类型检查、扩展 272 项测试及 core Embedding 14 项测试通过（另 2 项外部测试跳过）。

> 本文只回答「现在是什么样」。设计动机与取舍见
> [PLAN.md](./PLAN.md)、[PLAN-UI.md](./PLAN-UI.md)、[PLAN-VERSIONING.md](./PLAN-VERSIONING.md)、
> [DESIGN.md](./DESIGN.md)。
>
> 快照时间：**2026-12-12（+08:00）**
> 交付分支：`codex/startup-theme-build`（基于 `d8edbc7` 的写作界面打磨提交）
> 本期范围：**Windows MVP**（linux / macos 暂停）
> 2026-12-01 更新：桌面壳首屏配色已修改，验证见 §6.4。
> 2026-12-03 更新：已合入 `novelpad-c860211.patch`。core 与扩展构建、扩展类型检查、相关用例和 VS Code 1.85.0 壳补丁重放通过。
> 写作界面：书房把续写放在首屏，按作品和章节恢复光标与可见首行。Markdown 正文根据窗口宽度折行，宽屏下连续中文实测每行 40 字。隔离的 Windows 试用壳装入新扩展后，已验证跨重启续写、Copilot 原文预览及回到原光标。宣纸与夜墨的输入提示、键盘焦点和按钮悬停对比度已提高。
> 构建提速：Windows 试用构建沿用 VS Code 1.85.0 的完整编译与打包，只跳过源码符号改名。提交 `0fb48bc` 的 [CI 47134714544](https://github.com/pmcg125/novelpad/actions/runs/47134714544) 冷构建通过，整次运行 14 分 40 秒，Windows job 14 分 05 秒，Gulp 5 分 23 秒。新版整包的真机首启验收和产物体检均通过，试用壳与 Yarn 下载缓存已保存。
>
> 相关文档：[HANDOFF](./HANDOFF.md)（**先读这个**）、[INDEX](./INDEX.md)（文档入口）、
> [LESSONS](./LESSONS.md)（踩坑记录）

> **推送前置事项（2026-11-30）**：交接文档曾包含疑似真实 API 凭据明文，且已进入
> 本地 Git 提交；工作区中的明文已移除，但有效性及完整暴露范围未验证。应先撤销或
> 轮换凭据，并处理历史，再决定如何推送。本地 `origin/main` 跟踪引用的当前树未检出相同值，
> 但这不能证明远端最新状态或历史安全。本次未启动产品界面或运行测试套件；
> 已使用现有构建对示例作品执行只读图谱数据探针。

---

## 1. 一句话

**NovelPad = 作家的 VS Code。** 以 VS Code 1.85.0 源码为底座做薄定制，功能全部由扩展承载；
Markdown 是唯一事实来源，Git 做后端但作者只看到「时间线」。

目标用户：长篇小说作者、OC / 世界观构建者、多人写作工作室。

**两条底线：**

1. 正文永远可编辑、可选、可复制，不拿编辑手感换视觉。
2. 布局常量一个都不改：活动栏 48px / 标题栏 35px / 状态栏 22px。

---

## 2. 代码地图

```
packages/
  core/        纯逻辑，零 vscode 依赖
  cli/         novelpad export / check / stats / init
  extension/   功能主体，可独立装进标准 VS Code
  theme/       设计令牌 → 宣纸 / 夜墨主题（生成器）
  schema/      角色卡 / 章节 frontmatter / 项目配置 JSON Schema
shell/         源码定制层：overlay + patches + 构建校验
docs/          计划、设计、DOM 对照、现状
examples/      demo-novel + cannian（真实 OC 语料）
.github/       Shell Build / Extension CI / Release / Track Upstream
```

### 2.1 core

| 目录 | 职责 |
|---|---|
| `parser/` `project.ts` | frontmatter、章节模型、角色卡 / 世界观解析、作品加载 |
| `rules/` | lint 引擎 + 一致性 / 伏笔 / 文本规则 |
| `export/` | TXT / DOCX、投稿 / 印刷 Profile |
| `llm/` `copilot/` | OpenAI 兼容 Provider、续写 / 改写 / 问答 / 角色卡草稿 |
| `embedding/` | 分块、向量索引、余弦检索、DashScope Rerank |
| `decision/` | 审查、续写前预判、冲突裁决、素材归类 |
| `graph/` | 关系云图模型 + 剧情链模型 |
| `version/` | Git 封装、快照、diff、批注、合并、支线、AI 分账、托管 |

### 2.2 extension

贡献点规模（`packages/extension/package.json`）：

- **63** 条命令
- **7** 个视图：书房 / 章节 / 设定 / 图谱 / 批注 / 支线 / Copilot
- **42** 个 `configurationDefaults`
- **29** 个 `novelpad.*` 设置
- **7** 组快捷键

### 2.3 shell

```
shell/overlay/product.json                         品牌 / 应用 ID / Open VSX
shell/overlay/.../workbench.html                   L2 挂载点（一行 <link>）
shell/patches/001-menubar-toggle.patch             菜单栏默认 toggle
shell/patches/002-branding.patch                   品牌补丁
shell/scripts/apply.mjs                            overlay + patches 重放
shell/scripts/embed-extension.mjs                  把 vsix 解进壳
shell/scripts/check-*.mjs / verify-*.mjs            静态守卫
```

---

## 3. 已交付能力

2026-12-02 已产出 `dist/NovelPad-Demo-Windows-x64-2026-12-02-with-sample.zip`。GitHub Actions 正式 Windows 包已核对官方 SHA-256，再加入示例作品和试用说明。最终 ZIP 通过完整性检查，并用隔离 Windows 配置走通新建第四章、编辑保存、退出重启、从书房恢复和 TXT / Word 导出。

扩展详情图标已换成与桌面壳同款的摊开书。已检查 VSIX 实际包含 128×128 PNG。

书房新增「继续写作」。它按作品记住上次打开的章节，记录为空或章节已删除时推荐第一章未定稿的章节。章节树直接显示初稿、修改中或定稿及字数。Windows 隔离配置实测关闭并重开作品后，宣纸和夜墨下的继续写作卡片都能打开此前的第二章。

| 里程碑 | 状态 | 内容 |
|---|---|---|
| M0 基建 | ✅ | monorepo、章节模型、frontmatter、示例作品 |
| M1 导出 | ✅ | TXT / DOCX、Profile、CLI（PDF 未做） |
| M2 设定库 | ✅ | 树视图、lint、补全 / 悬浮 / 双链跳转、Schema、主题 |
| M3 Copilot | ✅ | `Alt+\` 续写、改写动作、设定问答、角色卡草稿、推理可见、**右侧聊天（已真机联调）** |
| M4 RAG | ✅ | Embedding + 增量索引 + Rerank + 决策模型审查 / 裁决 |
| M5 图谱 | ✅ | 关系云图、剧情发展链、伏笔开合（纯规则，不调模型） |
| M6 壳 | ✅ | 源码 overlay + 补丁 + Windows 完整构建 |
| M7 界面 | ✅ | L1~L5 全部落地：品牌、挂载点、皮肤、排版、书房 |

> 后续实测记录显示，Copilot、RAG 与决策模型均曾进行真实服务联调，见 §7.1；
> §3.4.1 是更早的接线排查记录，不代表最新验收状态。真实 API 用例默认跳过，
> 本次项目了解没有重新运行这些用例。M5 图谱是纯规则，不依赖模型。

### 3.0 界面实测（2026-11-28 23:20，真产物 + CDP 截图）

在同一份 CI 产物上跑真机，逐项确认界面呈现：

| 界面 | 状态 | 证据 |
|---|---|---|
| 书房（启动页） | ✅ 正常 | 问候语 + 书名 + 字数 + 进度环 + 未完成章节 + 4 按钮；190 字文本、6 个按钮、`acquireVsCodeApi: function` |
| 关系云图 | ✅ 正常 | 11 节点 / 15 关系，角色 / 地点 / 势力 / 物品 / 伏笔事件五种节点，图例、章节范围滑块、关系亲疏（"旧识"/"成员"/"养父"）全render |
| 剧情发展链 | ✅ 正常 | 泳道图，按出场次数排序 |
| 时间线 | ✅ 正常 | 空状态提示「写作时每隔一会儿会自动存一版」 |
| 章节树 / 设定树 | ✅ 正常 | 文件树展开、章节可点开 |
| 编辑器正文 | ✅ 正常 | frontmatter 高亮、正文可编辑、`[[林晚]]` 高亮、状态栏字数「172 / 1,060 字」 |
| 命令面板 Copilot | ✅ 8 条 | 截图可见，`Alt+\` / `Alt+Shift+\` 快捷键标注正常 |
| 重构菜单 Rewrite | ✅ 5 项 | `Ctrl+Shift+R` → Rewrite → 润色 / 扩写 / 缩写 / 换视角 / 口语化（Novel Copilot） |
| 编辑器右键菜单 | ⚠️ 只有批注 | 有「加批注 Ctrl+Alt+M」「提修改建议」，**没有 Copilot 项** |

注：截图里的「Your NovelPad installation appears to be corrupt」是**测试产物
必然出现**的——本地手工改过运行时文件，checksums 对不上。真实构建里补丁在
gulp 之前应用、checksums 在编译之后计算，不会有这个提示（见 `LESSONS.md` #1）。
| M8 版本与共创 | ✅ | **Novel git**：时间线、diff、批注、支线、AI 分账、托管 |

### 3.1 创作基础

- 章节树、设定树、保存时 lint 到 Problems。
- `[[角色名]]` 补全、悬浮角色卡、双链跳转。
- 状态栏字数：当前章 / 全书。
- 导出 TXT / Word，支持 default / submission / print 三套 Profile。

### 3.2 Copilot

| 操作 | 入口 |
|---|---|
| **聊天面板（右侧常驻）** | `Ctrl+Alt+C` / 命令「Novel Copilot 聊天」/ 右键「Novel Copilot 聊天」 |
| 续写（直接） | `Alt+\` |
| 续写（带要求） | `Alt+Shift+\` |
| 润色 / 扩写 / 缩写 / 换视角 / 口语化 | 选中文字 → 重构菜单（`Ctrl+Shift+R`）→ Rewrite |
| 问选中内容 | 选中文字 → 右键「问 Copilot 关于选中内容」 |
| 问问设定（一次性） | 命令「Copilot 问问设定」 |
| 生成角色卡 | Problems 灯泡 → 根据正文生成 YAML 草稿 |
| 查看上次思考 | 命令「查看上次思考过程」 |

- 推理过程用小说家口吻显示，续写完成后状态栏可点开。
- API Key 存 SecretStorage，不进 `settings.json`。
- 默认 provider `custom`（`127.0.0.1:8788/v1`），模型 `deepseek-v4.1-flash`。

#### 3.2.1 聊天面板（2026-11-29 新增）

右侧常驻 Webview 面板，作者边写边和 Copilot 聊这本书。

| 维度 | 实现 |
|---|---|
| 形态 | `createWebviewPanel(ViewColumn.Beside)`，`retainContextWhenHidden`，单例复用 |
| 为什么不是右侧辅助栏视图 | 基线 1.85 的扩展 API 不认 `secondaryBar`（`viewsExtensionPoint.ts` 里 0 处，d.ts 连 `ViewContainerLocation` 都没有，1.90 才转正）；只能走 Beside 面板 |
| 流式 | `LLMProvider.streamEvents`（本次提到接口）同时产出 reasoning + content，气泡上方实时显示「✎ 在想」批注 |
| 接地 | system 注入 `assembleContext`（书名/章节/出场人物/当前章结尾）+ `collectFacts`（设定事实），无依据即答「设定里没提到」，不编造 |
| 多轮 | 内存级 history，最多留 12 轮；清空按钮重置；面板关闭即清 |
| 采纳 | 每条回答「插入正文」走 `editor.edit` + `version.markAI`（与续写一致，进 AI 分账） |
| 停止 / 换 Key | 生成中按钮变「停止」（AbortController）；未配 Key 顶部黄条 + 错误气泡带「配置 Key」 |
| 入口 | 命令 4 条（chat/chatToggle/chatClose/askAbout）+ `Ctrl+Alt+C` + 编辑器右键 2 项；图谱「问 Copilot」改为带角色名调起（修了上轮「丢名字」缺口） |

实测（真产物 + 真实网关 `127.0.0.1:8788` + 真实 key，2026-11-29）：
面板渲染、meta 显示书名/模型、4 个建议芯片、输入框可打字；ready 握手使
「带预置问题新建面板」不丢问题；无 Key 时正确报「需要配置 API Key」+ 黄条。

**真模型联调已通过**（这是第一次真正跑通，不再是 mock）：

| 项 | 结果 |
|---|---|
| 流式分离 | reasoning 182 字 + content 120 字，首字 926ms、总 2.2s |
| 小说家口吻 | 「**作者**在问林晚目前掌握的信息。我得按设定事实说，别扩写。」无「用户」 |
| 接地 | 「至于更细的内情，**设定里没写，别急着替她补全**」 |
| 内容正确 | 准确引用「父亲的事」「信件」「清风茶馆」「第三章」 |
| 多轮 | 保留「她=林晚」的指代 |
| 401 | 抛 `LLMError`，status=401 |
| 插入正文 | 只取代码块，剔除「小提醒」等对话腔（见 LESSONS #26） |
| AI 分账 | 插入后快照 `origin.kind=ai`、`model=deepseek-v4.1-flash` |
| 插入位置 | 自动避开 frontmatter（见 LESSONS #25） |

颜色（本地探针 `getComputedStyle` 定论，夜墨）：4 个新变量全部命中 NovelPad
定义值——`inputValidation-errorBackground` = `rgba(229,88,107,0.15)`、
`-errorForeground` = `rgb(229,88,107)`、`-warningBackground` =
`rgba(217,160,74,0.15)`、`inputOption-activeBackground` = `rgb(31,45,40)`。
停止按钮常态 `rgb(92,184,166)`、stop 态淡红底 + 红字。

> 踩坑：最初用 `--vscode-errorBackground`，`check-themes` 全绿但真机读出来透明
> ——`errorBackground` 不是上游注册表里的 id（见 LESSONS #24）。改用注册过的
> `inputValidation.errorBackground` 后探针才命中。

守卫：`verify-chat-html.mjs`（webview 脚本语法 + 消息协议对齐）；`check-themes`
13/13；`chat-rules.test.ts` 17 例（围栏提取 + frontmatter 避让）。

#### 3.2.2 侧栏设定问答（2026-12-03 手工应用补丁）

新增 `novelpad.copilot.chat` 侧栏视图和「打开 Novel Copilot 聊天」命令。问答使用当前作品的设定检索结果，每次请求携带最近 4 轮对话。侧栏在内存中保留本次会话的完整对话，换作品或点清空时重置，关闭视图或点停止时中止当前请求。

### 3.3 RAG 与决策

- 本地默认 Qwen3-Embedding-0.6B 和 Qwen3.5-0.8B，向量列表另有 BGE-small-zh-v1.5，均使用 `Q4_K_M`。用户从书房选择下载，程序校验权重后写入用户数据目录。
- 作品打开时读取与当前模型匹配的已有索引。手动更新复用正文未改变的向量，也会刷新章节和人物等元数据。检索结果可用于续写，决策模型为续写预判、章节审查和冲突裁决提供建议。
- Windows CPU 实测两款向量模型均把相关中文段落排到首位，Qwen 更新时复用全部 3 个片段。Qwen 决策对正反两个中文样例返回预期判断。隔离试用壳已通过下载前状态、从命令建立索引、再次执行复用向量的验证。Windows 整包构建待运行。
- 百炼保留为显式可选后端，共用安全存储的 API Key。

### 3.4 图谱

- 关系云图：角色 / 地点 / 势力 / 物品 / 伏笔事件；设定卡 relations + 正文同场推断 + 伏笔因果。
- 剧情发展链：按出场次数选泳道，每章场景节点，伏笔埋下 / 回收。
- 纯 SVG 自绘，零依赖，只吃 `--vscode-*` 变量。
- **注意：图谱是纯规则实现，没有 LLM 抽取**（与 PLAN 里「LLM 提取 →
  事件链」不同）。边来自 frontmatter 的 `characters` / `locations` +
  正文同场共现 + `foreshadows` 因果，不调模型、不花钱、可复现。

#### 3.4.1 三块 AI 功能的接线状态（2026-11-28 排查）

**结论：代码与命令全部接好了，但从未对着真模型跑通过一次。**

| 层 | Copilot | RAG | 决策 | 图谱 |
|---|---|---|---|---|
| core 实现 | 21KB | 21KB | 19KB | 10.5KB |
| core 单测 | 21（3 skip） | 11（2 skip） | 11（4 skip） | 11 |
| 扩展层 | 6 文件 | `rag/manager.ts` | `decision/feature.ts` | `views/graph.ts` |
| 命令 | 9 | 2 | 4 | 2 |
| 快捷键 | `Alt+\` / `Alt+Shift+\` | — | — | — |
| Code Action | 有（生成角色卡 / 改写） | — | — | — |
| AI 分账 | 有（`version.markAI`） | — | — | — |
| 真模型验证 | **无记录** | **无记录** | **无记录** | 不适用 |

「skip」的都是 `NOVLEPAD_{LLM,EMBED,DECISION}_TEST=1` 才跑的真实 API
用例，全仓库找不到跑过它们的记录。e2e 脚本（`packages/extension/scripts/e2e.mjs`）
里也备好了这些步骤，同样默认跳过。

**已确认的接线缺口**（原先是静态阅读结论；现全部本地验证过修复）：

| 缺口 | 后果 | 状态 |
|---|---|---|
| `workspaceId` 缺省是 `""`，Rerank / 决策拼出 `https://.cn-beijing.…` | Rerank 静默降级为纯向量；决策报 HTTP 错，但提示是「审查失败」而不是「没配 workspace」 | ✅ 已修（creds-rules 纯判定 + 状态栏提示） |
| `DecisionFeature._provider` 与 `RagManager.reranker` 是 `??=` 缓存 | 改 Key / 改 workspace 后**必须重载窗口**才生效，配置监听形同虚设 | ✅ 已修（记录建缓存时的凭据，变了就重建） |
| `novelpad.rag.apiKey` 明文存 `settings.json` | 与 Copilot 的 SecretStorage 策略不一致，设置同步会把它带到别的机器 | ✅ 已迁（SecretStorage 优先，settings 兜底 + 迁移命令） |
| 图谱「问 Copilot」按钮丢了角色名 | webview 发了 `{type:"ask", name}`，宿主只执行命令、忽略 `name`，弹的是空白输入框 | ✅ 已修（带角色名调起聊天） |
| `classifyIngest`（素材归类）core 里有、扩展里没接 | 是个没有入口的能力 | 未接 |

**顺带修了一个更严重的**：`continue.ts` 用 `this.rag?.isIndexed` 做前置
判断，而 `isIndexed` 读的是 `this.index`——只有调用 `ensure()` 之后才被
赋值。**首次续写时它恒为 false，RAG 检索从未执行过。** 改成直接调
`search()`（内部会 `ensure()`，索引不存在时返回空数组）。

### 3.4.3 百炼接入参数（2026-11-29 确认）

```
workspaceId = llm-t6m8ulzq9jo8zss2
region      = cn-beijing
base        = https://llm-t6m8ulzq9jo8zss2.cn-beijing.maas.aliyuncs.com
```

端点探测：`/compatible-mode/v1/models`、`/compatible-mode/v1/systemone`、
`/compatible-api/v1/reranks`、`/compatible-mode/v1/embeddings` 全部返回
**401 而非 404** —— 路由正确、workspaceId 有效，只缺百炼的 API Key
（格式 `sk-...`，**不是**本地网关的 `11223344`）。

Key 存取已改为 SecretStorage。真机验证：`settings.json` 无明文、
`state.vscdb` 有键名但值加密、LocalStorage 无明文。

#### 3.4.2 界面上有没有做？

**2026-11-29 更新：加了右侧聊天面板后，「不可见」不再成立。** Copilot
现在有一个常驻、可发现的界面入口（`Ctrl+Alt+C` / 右键 / 命令）。RAG 与
决策仍是「命令面板级」，没有常驻界面。

| 界面位置 | AI 入口 |
|---|---|
| **右侧聊天面板** | **有（新）**：常驻 Webview，`Ctrl+Alt+C` / 右键「Novel Copilot 聊天」/ 命令 |
| 活动栏 NovelPad 容器 | 无独立视图（聊天是编辑器侧 Beside 面板，不占活动栏） |
| 书房（`views/studio.ts`） | 无。按钮：看时间线 / 写新一章 / 字数明细 / 看人物关系 / 云端备份 / 设置 |
| 编辑器右键菜单 | **有（新）**：「问 Copilot 关于选中内容」「Novel Copilot 聊天」（除批注两项外） |
| 聊天面板 `@novelpad`（上游 Chat） | 无。`chatParticipants` 在 1.85 不存在，改用自己的 Webview 面板 |
| 内联补全（灰字） | 无。一处 `InlineCompletionItemProvider` 都没有（有意：手动触发更省 token） |
| 状态栏 | 运行中临时出现（思考中… / 批注 N 字 / 索引 N），无常驻入口 |
| 命令面板 | 21 条 AI 命令（13 Copilot 含新增 4 + 2 RAG + 4 决策 + 2 图谱） |
| 快捷键 | `Alt+\` 续写、`Alt+Shift+\` 带要求、`Ctrl+Alt+C` 聊天 |
| 重构菜单（灯泡） | 选中 ≥4 字 → `Ctrl+Shift+R` → Rewrite → 润色 / 扩写 / 缩写 / 换视角 / 口语化（5 项）。`Ctrl+.` 是空的，因为 kind 是 `RefactorRewrite` 不是 `QuickFix` |
| 独立面板 | 5 个 webview：聊天 / 思考过程 / 问答 / 裁决 / 图谱 |

与 `PLAN.md` §6.3 的差距（设计里写了、实际没做）：

| PLAN 写的 | 实际 | 差距性质 |
|---|---|---|
| 续写走 `InlineCompletionItemProvider` | 命令插入整段文字（`Alt+\`） | 形态不同，不是缺陷——手动触发更省 token，也符合「不打断手感」 |
| Chat `@novelpad` 带工具 | 右侧聊天面板（Webview），无 `@` 提及 | 1.85 无 `chatParticipants`，用 Webview 自建；工具能力靠 `collectFacts` 接地，非 function-calling |
| `vscode.lm` 适配 | 无 | **1.85 做不到**（proposed API，1.90 才转正），走 OpenAI 兼容协议 |

`vscode.lm` 那条要特别注意：VS Code 1.85.0 的 `vscode.lm` 还是 proposed API，
第三方扩展用不了。PLAN 里那条要等上游转正，或者走 OpenAI 兼容协议（现在就是
这么做的）。这是版本限制，不是遗漏。


### 3.5 界面定制（M7）

| 层 | 落点 | 是否重编壳 |
|---|---|---|
| L1 品牌 | `shell/overlay/product.json` + 图标 | 是（一次） |
| L2 挂载点 | `workbench.html` 一行 `<link>` + `body.novelpad` | 是（一次） |
| L3 皮肤 | `packages/extension/media/workbench.css` | 否 |
| L4 排版 | `configurationDefaults` + 装饰 API | 否 |
| L5 视图 | 书房 / 时间线 / 图谱等 webview | 否 |
| **L0 默认值** | `shell/patches/003-shell-defaults.patch` + 扩展运行时 | 是（一次） |

- 标准 VS Code 里 `<link>` 404 静默失败 → 同一份扩展，两种外观。
- 正文霞鹜文楷随包：**97 片 woff2，约 4.4MB**，构建时校验分片与 CSS 双向一致。
- 系统 UI 优先鸿蒙黑体，缺失回退 `system-ui`（不随包分发）。
- 书房只在没有可见编辑器时打开，启动判断延迟 700ms。
- 段首缩进默认关闭（CSS 缩进会让光标定位左偏 2em）。
- 正文栏宽走上游「居中版式」+ `centeredLayoutFixedWidth`（900px ≈ 46 字），
  不用 CSS 限宽——Monaco 按容器实测尺寸排版，CSS 盖内部宽度会和每次
  layout 打架，光标点选错位。
- 中文界面：语言包随包内置（`vscode-language-pack-zh-hans` 1.85.0，
  370KB），菜单是「文件 / 编辑 / 查看」而不是 File / Edit / View。

**L0 为什么单列**：这四件事都无法由扩展在运行时解决，只能改壳的默认值或
在启动早期补文件。它们的问题形态都一样——**没有任何报错，只是看起来
「没做」**，所以每条都配了机器守卫：

| 问题 | 根因 | 修法 |
|---|---|---|
| 主题切换前短暂显示 VS Code 配色 | 原生窗口和工作台有各自的首屏配色，启动时早于主题文件加载 | 构建时从宣纸、夜墨生成两处共用的配色。壳默认跟随系统，扩展只为旧壳保留兼容设置 |
| 图标全变空方块 | UI 字体规则选中 `.monaco-workbench .part`（图标住在大容器里） | 只给真正承载文字的元素设字体，`.codicon` 显式保住图标字体 |
| 正文铺满 1900px | `wordWrap:on` 按窗口宽度换行 | 居中版式 + 固定 900px |
| **受限模式扩展不激活** | manifest 缺 `capabilities.untrustedWorkspaces`，上游默认 `supported=false` | 声明 `supported: true` |
| 首启动信任弹窗 | `security.workspace.trust.enabled` 默认 true | 补丁改默认值 false |
| 首启动英文界面 | `argv.json` 与 `languagepacks.json` 都在「读取时还不存在」 | 单一 bootstrap 补两份文件 |

### 3.6 Novel git（版本管理）+ 共创（M8）

**Novel git** 是这套系统的产品名：作者的稿子有一个自动存档的版本库，
他不需要知道底下是 git。名字的用处是让文案有个指代（「Novel git 已存档」），
而不是说「快照」「ref」「提交」。

| 能力 | 状态 |
|---|---|
| 自动存档（空闲 / 切章 / 关窗） | ✅ 每章保留 20 个 |
| 里程碑（作者「存一版」） | ✅ 推进主干 |
| 时间线（按天分组、自动存档折叠） | ✅ 面板标题带 Novel git |
| 段落级 + 字级 diff、未变段落折叠 | ✅ |
| 编辑批注（波浪线、悬停线程、接受建议） | ✅ |
| 支线（worktree、按章并回主稿） | ✅ |
| AI 分账（撤销这次续写） | ✅ |
| GitHub 一键连接 / 备份 / 取回 | ✅ |

代码位置：`packages/core/src/version/`（11 个文件，131 KB，是最大的内核模块）。
名字一致性由 `check-novel-git.mjs` 守卫（7 项 + 7 例自检）。

---

## 4. 版本管理当前实现

### 4.1 数据模型

```
refs/heads/main                    作者的主稿（托管推的就是它）
refs/novelpad/auto/<章>/<时间戳>    自动存档，每章滚动保留 20 个
refs/novelpad/milestone/<id>       里程碑，永久
refs/novelpad/publish/<tag>        发布版，永久

.novelpad/version/snapshots.json   本地索引（故意不进 git）
.novelpad/annotations.jsonl        批注（随 git 共享）
```

**索引是缓存，ref 才是真相。** 索引丢了可以从 ref 重建；换机器取回则用
`backfillFromRefs` 只补缺失项，不覆盖作者写的标签 / 备注 / 字数 / AI 来源。

### 4.2 快照

- 用临时索引（`GIT_INDEX_FILE`）+ `commit-tree`，不碰作者 HEAD / index。
- 自动存档 `parent: "none"`，一个快照一个独立根提交，滚动清理只删 ref。
- **`base` 语义**：不传 = 从空树起步，树只含本次 paths；在已有分支上追加提交必须传
  `base`，否则其余章节会从历史里消失。
- 没有 git 身份时用环境变量兜底（`GIT_AUTHOR_*`），不写仓库配置。

### 4.3 主干

- `resolveTrunk` 解析当前分支；分离 HEAD 返回 `undefined`，不硬造分支名。
- 里程碑落主干：`base = trunk.tip`、`parent = trunk.tip`。
- 主干未出生时造独立根提交，且 `paths` 强制 `["."]`。
- 推进主干用带旧值的 `update-ref`（乐观锁，`raced`），必须跟
  `reset --mixed <新> -- .`，否则 `git status` 会显示整部稿子被删。
- 内容与主干一致时不造新提交，但里程碑 ref 补挂到主干顶端，避免标签丢失。

### 4.4 托管

- 凭据顺序：SecretStorage → `gh auth token` → 作者粘 PAT。
- 一次性 `GIT_ASKPASS` + 环境变量，**绝不写 `.git/config`**。
- `push()` 必须显式 `<分支>:<分支>`，并额外推 `refs/novelpad/{milestone,publish}/*`；
  不推 `auto`。
- `ensureHostingFetch()` 把额外 refspec 写进 `remote.<name>.fetch`，否则 clone / fetch
  只取 `refs/heads/*`，时间线永远回不来。
- `pull()` 不用 `git pull`（多 refspec 会报 `Cannot fast-forward to multiple branches`），
  改为 `fetch` + `merge --ff-only`。
- 备份顺序固定：`saveNow` → `ensureRepo` → `syncTrunk` → `push`。
- 推成功但主干没前进，必须报「云端只到上一版」。
- 取回后**先 `backfillFromRefs` 再判断 `updated`**：新机器首次取回正文已最新，
  但里程碑 ref 是这次才回来的。

### 4.5 共创

- 批注锚定：quote + prefix/suffix + 偏移四级回退；失配标 `orphaned`，不静默丢失。
- 支线：`git worktree` 到作品目录外平级；建线前 `ensureBaseline`；
  本地索引写 `.git/info/exclude`，不碰作者 `.gitignore`。
- 合并粒度是**章**，冲突时人工挑选，不做文本自动合并。
- AI 标记 15 分钟 TTL、用一次即消费；撤销时只删 AI 新增段，`changed` 段一律不动。

### 4.6 必须保持的不变量

1. 快照不污染作者索引 / 暂存区 / 分支指针。
2. 在已有历史上追加提交必须带 `base`。
3. 推进主干必须 CAS + `reset --mixed`。
4. push 必须显式 refspec；里程碑 ref 必须随推。
5. 托管配置必须让 fetch 能取回 `refs/novelpad/*`。
6. pull 只快进，不自动合并。
7. 取回只补索引，不重建覆盖。
8. 任何「存了但没接上主干」都必须如实告诉作者。

---

## 5. 构建与发布

### 5.1 Shell Build

`.github/workflows/shell-build.yml`：

| Job | 内容 |
|---|---|
| `prepare` | 计算 `gulp=true/false`、生成矩阵（默认仅 windows） |
| `build-extension` | 构建并打包 `novelpad.vsix` |
| `shell` | checkout 上游 1.85.0 → overlay/patches → 依赖 → `gulp vscode-win32-x64` → 嵌入扩展 → 取语言包 → 内置语言包 → 两个默认值守卫 → zip |
| `patch-check` | 不编译，验证补丁可重放 + 13 项静态检查 |

`patch-check` 的 13 项检查：

1. 内置扩展链路
2. 验证壳默认值补丁（真跑 `git apply` + argv 模板求值，17 项）
3. 皮肤选择器
4. `configurationDefaults`（含 `capabilities.untrustedWorkspaces`）
5. 字体分片
6. 字形覆盖
7. 主题颜色完整性
8. 构建闸门（7 种事件组合）
9. workflow shell 安全性
10. workflow shell 判据自检（5 例）
11. 版本管理端到端（真实 git）
12. 产物体检判据自检（16 例合成 zip）
13. 补丁重放

**workflow shell 守卫为什么必要**：windows runner 默认 shell 是
PowerShell，不认 bash 的 `\` 续行。这类错误只有 windows job 真跑到那一步
才暴露，而前面的 gulp 编译要 30 分钟——本轮就是编译成功之后才炸在
`内置中文语言包` 上，报错是 `ParserError: Unexpected token '\'`，
与「跑一个 node 脚本」看起来毫无关系。

`shell` job 里另有 4 步与首启动默认值相关：

```
取中文语言包           从 Open VSX 取 1.85.0，sha256 校验
内置中文语言包         解压到 extensions/，生成相对路径模板
壳默认值自检判据       用真实产物做正反 3 例（证明守卫能分辨对错）
检查壳默认值           三件事都编进产物 + bootstrap 时序正确
```

**构建闸门**：只有手动触发且明确勾掉 `gulpBuild` 才走占位；
push / tag 一律真编译。`check-gate.mjs` 从 YAML 抠 bash 正文跑 7 种组合，
防止再次出现「空壳全绿」。

### 5.2 Extension CI

`.github/workflows/extension.yml`：

- windows + ubuntu：install → build → typecheck → unit tests → package vsix
- windows 再跑真实 VS Code 宿主 e2e

### 5.3 Release

`.github/workflows/release.yml`：

- tag `v*` 触发
- 构建 vsix → 等同一 ref 的 Shell Build → 下载 `NovelPad-windows` → 发 Release
- 发布说明标注「本期仅 Windows」

⚠️ 仓库至今**没有打过 tag**，这条链路尚未端到端跑通。

### 5.4 上游跟踪

`.github/workflows/upstream-track.yml`：每月 3 日检查新版；
补丁重放成功开 PR，失败开 Issue。

---

## 6. 当前状态（2026-11-28 18:40）

### 6.1 Git

| 项 | 状态 |
|---|---|
| 分支 | `main`，已推 `origin/main` |
| HEAD | `5e5140d docs: 记下批量化排查方法 + 守卫的两个环境陷阱` |
| tag | `v0.1.0-demo`（在 `94bec27`，Release 已发布） |
| 工作区 | 仅用户自己的改动（见下） |

用户自己的改动，**不要提交 / 不要动**：

- `M README.md`
- `M docs/design/mockups/lore.css`
- `D docs/design/preview/{compare,graph,lore,studio-dark,studio-light}.png`
- `D shell/scripts/shot-mockups.mjs`

### 6.2 CI

| 运行 | 提交 | 状态 |
|---|---|---|
| Shell Build `46143657915` | `1ff506b` | ✅ **success（全绿）** |
| Extension CI `46143657925` | `1ff506b` | ✅ success |
| Shell Build `46132869052` | `284c548` | ❌ failure（两个新守卫自身跑不起来，已修） |
| Shell Build `46116774493` | `0966aa4` | ❌ failure（语言包步骤 PowerShell 语法崩，已修） |
| Extension CI `46115089442` | `4af0742` | ❌ failure（测试用盘符造路径，已修） |
| Shell Build `46108630776` | `94bec27` | ✅ success（真编译，tag 触发） |
| Release `46108630738` | `94bec27` | ✅ success |

`46143657915` 的关键步骤（全部 OK）：

```
patch-check
  验证壳默认值补丁          17/17（真跑 git apply + argv 模板求值）
  检查 workflow shell 安全性  4 个 workflow 全过
  workflow shell 判据自检     8/8
  产物体检判据自检            16/16
windows
  构建（gulp vscode-win32-x64）
  取中文语言包               sha256 校验
  内置中文语言包
  壳默认值判据自检            8/8（合成夹具）
  检查壳默认值                6/6
  产物体检                   含语言包与模板两项
```

### 6.3 产物

| 产物 | 说明 |
|---|---|
| `NovelPad-1.85.0-windows.zip`（`94bec27`） | 131.4MB，已发布在 Release `v0.1.0-demo` |
| `novelpad.vsix` | 4.6MB，已发布在 Release |
| Shell 压缩包（`1ff506b`） | CI 已产出；应含语言包与首启动模板 |

### 6.4 首启动实测（本地真机，2026-11-28）

用 CDP 接运行中的窗口读真实计算值，模拟**全新安装**（删 `argv.json` +
空 `userData`），一次启动：

```
argv.json 生成且中文          ✓
languagepacks.json 生成       ✓
clp 缓存生成（真读了翻译）    ✓
扩展已激活                    ✓
界面中文 8/8 菜单             ✓  文件(F) 编辑(E) 选择(S) 查看(V) ...
无信任对话框 / 无受限横幅     ✓
主题生效 #201f1c（夜墨）      ✓
栏宽生效（2 个 margin，600px）✓
```

切换系统深浅色后界面实时跟随：`#201f1c` → `#f7f3e8`（宣纸），无需重启。

2026-12-01 的隔离 Windows 壳对照中，旧构建的编辑区依次出现 `#1e1e1e`、
`#1f1f1f` 和 `#201f1c`。在旧产物副本应用同等改动并停用扩展入口代码后，
模拟系统深色和浅色，启动画面与工作台采样分别始终为 `#201f1c` 和 `#f7f3e8`。
模拟系统浅色时，显式选择 `Default Dark Modern` 的配置仍生效。补丁已在锁定的
VS Code 1.85.0 源码上通过重放检查，完整 Gulp 构建和新产物验收仍待执行。
在隔离壳中恢复扩展入口后，首启动验收 11/11 通过。单独把启动背景改回旧色，
配色判据失败，其余 10 项通过。

---

## 7. 验证基线

### 7.1 最近一次实测（2026-11-30，本机）

| 项 | 结果 |
|---|---|
| extension 单测 | **235 passed**（11 个文件） |
| core 纯逻辑单测 | **107 passed / 9 skipped**（不含需要 spawn git 的用例） |
| core 全量 | **无法在本机跑通**——见 §7.2 |
| 守卫 | **12 / 12 全绿**（16 个守卫中，能在本机独立运行的 12 个） |
| `tsc --noEmit` | core / extension 均干净 |
| 真机验证 | Copilot 聊天 / RAG / 决策 / 书房 / 图谱 / 时间线 全部通过 |

`e2e-version.mjs`（61 项真实 git）与 `probe-trunk.mjs`（31 项）**未在本轮重跑**，
上次通过是 11-28。

### 7.2 本机测试环境的已知问题（不是产品缺陷）

实测（2026-11-30）：

```
git --version    中位 204ms     cmd /c echo    132ms
node --version   中位 132ms     写 1MB 文件      5ms
```

**任何 exe 的 spawn 都要 130–200ms**，磁盘 IO 只有 5ms。这是环境层面的
（Defender 实时扫描特征）。

后果：

- `merge.test.ts`（60 例真实 git）→ **359 秒**
- `branch.test.ts`（26 例）→ **196 秒**
- `remote.test.ts`（38 例）→ **183 秒**
- vitest 默认 `testTimeout` **5 秒**（`vitest.config.ts` 没配）
- → 超时 → `afterEach` 的 `rmSync` 被打断 → `EPERM` → 大面积假失败

**已用干净 HEAD 验证过同样失败**，所以与代码改动无关。

两个待办修复（都还没做）：

1. `packages/core/vitest.config.ts` 加 `testTimeout: 30_000`
2. 清理函数对 `EPERM` 加重试（改名后删）

对照：历史上 core 全量约 **225 秒**，现在单文件就要 359 秒——环境恶化了 10 倍。

### 7.3 上一次完整验证（2026-11-28 14:30，环境尚正常时）

| 项 | 结果 |
|---|---|
| core 单测 | **422 passed / 9 skipped** |
| extension 单测 | **206 passed**（9 个文件） |
| `e2e-version.mjs` | **61 项全过**（真实 git，含 clone → 取回 → 重建时间线） |
| `probe-trunk.mjs` | **31/31**（主干 / 托管链路探针） |
| `tsc --noEmit` | core / extension / cli 均干净 |
| Windows 完整壳构建 | run `46108630776`，约 37 分钟 |
| 首启动真机（CDP） | **9/9**（见 §6.4） |
| `check-themes.mjs` | 13 项全过 |
| `verify-artifact-selftest.mjs` | **16/16** |
| `verify-patch-003.mjs` | **17/17**（含真跑 `git apply` + argv 模板求值） |
| `verify-shell-defaults-selftest.mjs` | **3/3**（未打补丁红 / 打上绿 / 改回红） |
| `check-gate.mjs` | 10/10 |
| `check-workflow-shells.mjs` | 4 个 workflow 全过（零依赖） |
| `check-workflow-shells-selftest.mjs` | **8/8**（含扫描器自身正确性） |

新增的守卫都是「先证明它能分辨对错」才接进 CI：产物体检用合成 zip 做正反
16 例，壳默认值用真实产物做正反 3 例，补丁用临时目录真跑 `git apply` 并
**抽出 argv 模板数组求值**。只会报错的守卫比没有守卫更糟。

真实模型测试默认跳过，需要显式打开：

```bash
NOVLEPAD_LLM_TEST=1
NOVLEPAD_EMBED_TEST=1
NOVLEPAD_DECISION_TEST=1
```

---

## 8. 已知限制与技术债

| 项 | 影响 | 计划 |
|---|---|---|
| 只做 Windows | linux / macos 用户暂时没有壳 | 本期不做；矩阵分支保留，手动传 `platform=linux` 或 `platform=darwin` 仍可编 |
| 无 PDF 导出 | 只有 TXT / DOCX | M9 再评估（Edge headless + Paged.js） |
| 真实模型测试默认跳过 | CI 不覆盖线上 API 行为 | 本地显式开环境变量跑 |
| 上游补丁漂移 | 每月 VS Code 更新可能冲突 | `upstream-track` 自动试重放，冲突开 Issue；现有 3 个补丁都有独立验证脚本 |
| 主题 JSON 是生成产物 | 手改会被构建覆盖 | 只改 `packages/theme/scripts/build.mjs` |
| Windows 完整编译耗时 | 首次构建或桌面壳输入变化时约 30~60 分钟 | Shell Build 可缓存尚未嵌入扩展的 Windows 壳。命中仍重打包并验收，真实 CI 命中待验证 |
| README 里程碑清单过期 | 与实际状态不一致 | README 是用户正在改的文件，暂不动 |
| 交接文档曾含明文 API 凭据 | 工作区明文已移除，但本地 Git 提交仍含该值 | 先撤销或轮换并评估历史；处理前不要推送 |
| 图谱同场边的端点被错误拆分 | ID 含连字符时可产生悬空边；示例作品中复现 1 条 | 修复 `packages/core/src/graph/model.ts` 的键编码，补端点有效性验证；界面影响未实测 |
| Extension CI 矩阵任务使用相同 artifact 名 | Windows / Ubuntu 都上传 `novelpad-vsix`；按 upload-artifact v4 的限制可能冲突 | 给矩阵任务使用不同名称；本次未查实际 CI 失败日志 |
| 无 OAuth / 无 CRDT | 设计取舍，不是缺陷 | 借 `gh` 登录态；共创只做批注 + 分工 |
| `novelpad-test.vsix` 过期 | 容易误用 | 以 `novelpad.vsix` 或 CI artifact 为准 |
| 语言包固定 1.85.0 | 上游升版本时翻译键可能对不上 | `fetch-language-pack.mjs` 里版本与 sha256 一起改；不匹配会当场红 |
| 首启动 bootstrap 只补不覆盖 | 作者手工改过 argv.json 后不再动它 | 有意为之：不覆盖用户选择 |
| 中文语言包只内置简体 | 繁体 / 日文用户看到英文 | 需要时按同一脚本加第二个 locale |

**已修的四个「静默失效」**（都表现为「看起来没做」，无报错）：

| 问题 | 修法 | 守卫 |
|---|---|---|
| 首屏短暂显示默认主题 | 原生窗口与初始工作台使用构建期配色 | 隔离 Windows 壳通过深浅色对照，新构建的 CI 验收待跑 |
| 图标变空方块 | 字体规则不再选中 `.part` 容器 | CDP 读 computed font-family |
| 正文铺满整屏 | 居中版式 + 固定 900px | CDP 数 `.centered-layout-margin` |
| 受限模式扩展不激活 | `capabilities.untrustedWorkspaces` | `verify-defaults.mjs` |

---

## 9. 当前阶段与待验收项

12 月 13 日写作版已在本机验证两部作品交替重启，分别恢复到第 3 行第 3 列、第 4 行第 2 列。云端整包尚待构建。完整优先级见 [产品打磨计划](./PLAN-POLISH.md)，剩余验收项见 [交接说明](./HANDOFF.md)。

推送前仍需留意本地历史中的疑似凭据。工作区已移除明文，轮换情况和历史暴露范围需另行确认。

### 已完成的（近期）

- ✅ **三块 AI 全部真机联调通过**（不再是 mock）
  - Copilot：流式 + 推理可见 + 小说家口吻 + 接地
  - RAG：189 块 / 40781 tokens，rerank 提升明显
  - 决策：OOC 抓出（0.99 / 1.00）
- ✅ 右侧 Copilot 聊天面板（`Ctrl+Alt+C`）
- ✅ 版本系统正式命名 **Novel git**
- ✅ 百炼 Key 迁到 SecretStorage（真机验证无明文）
- ✅ 修掉三个静默缺口（workspaceId 校验 / 缓存失效 / 明文 Key）
- ✅ 修掉「RAG 从未生效」（惰性 getter 自锁，LESSONS #27）
- ✅ 撤销「书房空白」误判（LESSONS #14）
- ✅ 主题激活、图标字体、正文栏宽
- ✅ 受限模式能力声明、信任机制默认关闭
- ✅ 首启动中文（语言包内置 + 双 bootstrap）
- ✅ 宣纸、夜墨已用于首屏工作台和启动画面（隔离 Windows 壳验证，新产物待验收）

---

## 10. 常用命令

```bash
# 安装与构建
pnpm install
pnpm build
pnpm typecheck
pnpm test

# CLI
node packages/cli/dist/cli.js stats  examples/demo-novel
node packages/cli/dist/cli.js check  examples/demo-novel
node packages/cli/dist/cli.js export examples/demo-novel

# 扩展
cd packages/extension && pnpm package     # 生成 novelpad.vsix

# 壳相关静态检查（需要上游源码）
node shell/scripts/apply.mjs upstream
node shell/scripts/check-css.mjs upstream packages/extension/media/workbench.css
node shell/scripts/verify-defaults.mjs upstream packages/extension
node shell/scripts/check-fonts.mjs packages/extension/media/fonts
node shell/scripts/check-themes.mjs packages/extension
node shell/scripts/check-gate.mjs
node shell/scripts/e2e-version.mjs

# 壳默认值相关（不需上游源码，秒级）
node shell/scripts/verify-patch-003.mjs          # 补丁可落地 + argv 模板求值
node shell/scripts/fetch-language-pack.mjs .lp   # 取语言包并校验 sha256

# 拿到构建产物后（<app> = resources/app）
node shell/scripts/embed-language-pack.mjs <app> .lp/*.vsix --locale zh-cn
node shell/scripts/verify-shell-defaults-selftest.mjs <app>   # 判据自检 3 例
node shell/scripts/verify-shell-defaults.mjs <app>            # 守卫 6 项
node shell/scripts/verify-artifact.mjs NovelPad-*.zip --expect-flat
node shell/scripts/verify-artifact-selftest.mjs               # 判据自检 16 例

# e2e（真实 VS Code 宿主）
node packages/extension/scripts/e2e.mjs
NOVLEPAD_LLM_TEST=1 node packages/extension/scripts/e2e.mjs
```

改上游补丁的正确流程（**不要手写 hunk 头**）：

```bash
node shell/scripts/make-patch-003.mjs    # 从真实上游生成 003
node shell/scripts/verify-patch-003.mjs  # 真跑 git apply + 语义检查
```

hunk 头是手算的，数错一个数字就报 `corrupt patch`；更隐蔽的是「数对了但
上下文少一行」——那会变成一个能 apply 却把代码改错位置的补丁。所以 003
由脚本生成，源头只有 `make-patch-003.mjs`。

本机注意：

- PowerShell 会破坏中文与引号：改文件用编辑工具，一次性脚本写成 `.mjs` 再执行。
- 提交信息走文件：`git commit -F msg.txt`。内联 `-m` 里带 `"C:\"` 这类内容
  会被 PowerShell 解析坏（实测报 `fatal: Invalid path '/fake'`）。
- vitest 在本机建议 `--pool=forks --poolOptions.forks.singleFork=true`。
- core 全量测试约 225 秒。
- 改 core 导出后先 `pnpm --filter @novelpad/core run build`，再跑 extension typecheck。
- 单测里**不要**用 `path.join("C:", ...)` 造路径：Windows 上是盘符，Linux 上
  只是普通目录名，`path.join` 会把它当相对路径拼，同一个测试两个平台结果不同
  （CI 就这样红过一次）。用 `os.tmpdir()`。
- 真机验证靠 CDP，不靠截图：这台机器上终端窗口会盖住 NovelPad，截屏拿到的是
  终端。用 `Page.captureScreenshot`，它截的是渲染器自己的画面。
- 连 CDP 用 `http.request` + `127.0.0.1`，不要用 `fetch`：undici 在慢启动场景下
  会报 `fetch failed` / `ECONNREFUSED`，而同端口的 `http` 请求是通的。
- 杀进程后要等它真的消失再启动：Electron 单实例锁未释放时新进程会直接退出，
  表现为端口永远不开。
- **改运行时的 `workbench.desktop.main.js` 会让完整性校验红掉**，弹「安装似乎
  损坏」。真实构建里补丁在 gulp 之前应用、checksums 在编译之后计算，不会出现。
- 守卫脚本**不要依赖 node_modules**：`patch-check` 为了秒级出结果，把所有
  静态检查放在 `pnpm install` 之前。用 js-yaml 解析 workflow 就栽在这上面
  （报「找不到 js-yaml」）。需要的话手写极简扫描器，或把这一步挪到 install 之后。
- 守卫的**夹具不要拿构建产物**：CI 产物是打过补丁的，而自检常要断言
  「未打补丁必须红」。用合成的最小夹具，几十行假文件就够，且完全确定。
- **同一个判据在不同层写法不同**，比如 locale：源码是 `'\t"locale": "zh-cn",'`、
  编译产物是 `"\t\"locale\": \"zh-cn\","`、argv.json 成品是 `"locale": "zh-cn"`。
  判据要认全三种，否则在真实产物上永远红——而这个漏洞只有在守卫真被跑到
  时才暴露。

### 排查方法：先批量，再统一修

连续踩了多次「修一处坏一处」，都是因为在 CI 上逐个试（一次 35 分钟）。
正确做法是**先把可能原因全列出来一次性验证**：

1. 把失败步骤的日志一次抓全，不要一次只看一条报错
2. 对每个失败项问「这个脚本在 CI 环境里和本地有什么不同」——
   依赖？路径？平台？产物状态？（本轮四个可能原因里有两个就是「产物状态」）
3. 本地造出**与 CI 相同的环境**再验证：无 `node_modules`、已打补丁的产物、
   空 userData。造不出来就先别推
4. 修完跑一遍**全量回归**（所有守卫一起跑），别只跑刚改的那个
5. 提交信息里写清「为什么会出现这类问题」，不只是「改了什么」

---

## 11. 关键文件索引

| 想改什么 | 看哪里 |
|---|---|
| 产品计划 / 里程碑 | `docs/PLAN.md` |
| 界面五层 / 书房 / 字体 | `docs/PLAN-UI.md` |
| 版本管理 / 共创 / 托管 | `docs/PLAN-VERSIONING.md` |
| 颜色 / 字体 / 组件规范 | `docs/DESIGN.md` |
| 皮肤选择器对照 | `docs/design/dom-map.md` |
| 主题颜色 | `packages/theme/scripts/build.mjs` |
| 扩展入口 | `packages/extension/src/extension.ts` |
| 版本接入层 | `packages/extension/src/features/version.ts` |
| 托管接入层 | `packages/extension/src/features/host.ts` |
| 时间线视图 | `packages/extension/src/views/timeline.ts` |
| 书房视图 | `packages/extension/src/views/studio.ts` |
| git 内核 | `packages/core/src/version/repo.ts` |
| 快照 / 主干 / 索引 | `packages/core/src/version/snapshot.ts` |
| 推送 / 拉取 / 远端 | `packages/core/src/version/remote.ts` |
| 壳 overlay | `shell/overlay/` |
| 补丁 | `shell/patches/`（003 由 `make-patch-003.mjs` 生成，别手改） |
| 壳默认值（信任 / 语言 / bootstrap） | `shell/patches/003-shell-defaults.patch` |
| 壳默认值的守卫 | `shell/scripts/verify-shell-defaults.mjs` |
| 补丁生成器 | `shell/scripts/make-patch-003.mjs` |
| 语言包下载 / 内置 | `shell/scripts/fetch-language-pack.mjs`、`embed-language-pack.mjs` |
| 皮肤 L3 | `packages/extension/media/workbench.css` |
| 主题激活 / 栏宽 | `packages/extension/src/features/shell-theme.ts`、`measure.ts` |
| 扩展能力声明 | `packages/extension/package.json` 的 `capabilities` |
| 构建流程 | `.github/workflows/shell-build.yml` |
| 发布流程 | `.github/workflows/release.yml` |
