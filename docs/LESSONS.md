# 踩坑记录

## 2026-12-13 · 正文恢复后不能只依赖读文件事件

在 Windows 作品副本上强制退出，再打开时第三章出现在编辑器里，保存却报「尚未核对原文件，请先保留副本再重新打开章节。」宿主可从备份恢复脏文档，跳过正文提供器的读取。快速切章时，上一章保存触发的刷新也可能早于下一章的打开事件。首次复现的第三章草稿记录了空串哈希 `e3b0c44298fc`，磁盘原稿哈希前缀为 `5428ef49fbe9`。

关闭文档时才释放基线。恢复时同时比对本机草稿正文和原稿哈希，无法确认时只允许保留副本。回归时在同一作品内同时制造外部修改和正常未保存的两章，强制退出后分别验证。检查书架位置须等选区恢复，不能仅凭编辑器已经显示就断言光标归零。

> **只记「真实发生过」的坑，不写理论。** 每条必须包含：现象、根因、
> 正确做法、怎么防。
>
> 作用：长程开发中同一个坑会被不同的人（或同一个人的不同会话）重复踩。
> 上下文一压缩，教训就没了。写在这里才留得住。
>
> 排序：最近踩的在前。

## 2026-12-12 · 空配置验收漏掉了升级后的英文界面

原包 `8dbb7e4` 的 `verify-first-run.mjs --legacy-locale` 实际输出 `FAIL  界面语言 = zh-cn  (lang=en  中文菜单 1/8)` 和 `FAIL  不完整缓存已重新生成中文翻译  (0 个翻译包)`。旧启动逻辑只在文件不存在时写中文模板。旧 `argv.json` 已存在但无语言项时，Windows 外壳仍可选用英文，而扩展里的“稿件”始终是中文。上次交付分支没有带上主工作区的修复或旧配置验收步骤。

主进程须在读取 NLS 前解析默认语言、校正路径并识别残缺的缓存。补译后同步更新内置扩展版本和模板，避免旧缓存复用。验证时用同一整包分别运行全新和升级配置，保留已有启动项。修正版两次均为 `lang=zh-Hans`、8/8，升级场景重新生成 15 个翻译文件，显式选择英文仍生效。

另一次实测中，工作台标签已叫“书房”时截图中央仍为空白。验收现通过 CDP 进入 Webview，等待“新建作品”和“打开已有作品”按钮可见、启用且已绑定操作后再截图。原先的标签和配色检查无法证明内容已加载。

这次回归已纳入 [产品打磨计划](./PLAN-POLISH.md)。交付时将提交号、安装包、配置场景和截图一起记录，以便识别本地已修复但交付包仍缺失的改动。

---

## 索引

| # | 坑 | 类别 |
|---|---|---|
| [40](#40-补丁校验重复下载已检出的上游源码遇到限流) | 补丁校验重复下载已检出的上游源码遇到限流 | CI 依赖 |
| [39](#39-特殊章节标题导致解析失败并暴露覆盖风险) | 特殊章节标题导致解析失败并暴露覆盖风险 | 稿件安全 |
| [38](#38-复用向量时带回了旧章节元数据) | 复用向量时带回了旧章节元数据 | 索引增量更新 |
| [35](#35-windows-冷构建耗时主要在符号改名) | Windows 冷构建耗时主要在符号改名 | 构建性能 |
| [34](#34-续写探针把-windows-盘符大小写当作不同文件) | 续写探针把 Windows 盘符大小写当作不同文件 | 验证失误 |
| [33](#33-调试端口就绪时-页面还没有-dom) | 调试端口就绪时，页面还没有 DOM | 验收时序 |
| [32](#32-消费者类型检查读到过期的-core-声明文件) | 消费者类型检查读到过期的 core 声明文件 | 构建顺序 |
| [31](#31-只改默认主题名没有覆盖启动配色) | 只改默认主题名没有覆盖启动配色 | 时序 |
| [30](#30-用实体-id-里也会出现的分隔符拼接再拆分图边) | 用实体 ID 里也会出现的分隔符拼接再拆分图边 | 数据建模 |
| [29](#29-联调凭据写进-git-跟踪的交接文档) | 联调凭据写进 Git 跟踪的交接文档 | 凭据暴露 |
| [28](#28-把进程创建慢误判成磁盘或句柄问题) | 把「进程创建慢」误判成磁盘 / 句柄问题 | 环境差异 |
| [27](#27-用惰性-getter-当执行前提rga-从未真正生效) | 用惰性 getter 当执行前提 → RAG 从未真正生效 | 静默失效 |
| [26](#26-插入正文把-ai-的对话腔写进了稿子) | 插入正文把 AI 的「对话腔」写进了稿子 | **产品底线** |
| [25](#25-点聊天面板时-activetexteditor-变成-undefined) | 点聊天面板时 `activeTextEditor` 变 undefined | 时序 |
| [24](#24-守卫查得到色在-json-里定义却查不出它不是上游注册表的真-id) | 守卫查得到「色在 JSON 里定义」，查不出它不是上游注册表真 ID | 守卫盲区 |
| [23](#23-把-js-嵌在-ts-模板字面量里tsc-查不出语法错) | 把 JS 嵌在 TS 模板字面量里，tsc 查不出语法错 | 静默失效 |
| [22](#22-三块-ai-功能只有-mock-验证却标了完成) | 三块 AI 功能只有 mock 验证，却标了 ✅ | 验收缺口 |
| [21](#21-默认主题名差一个字符静默回退蓝色) | 默认主题名差一个字符 → 静默回退蓝色 | 静默失效 |
| [20](#20-补丁生成器-trimend-吃掉-hunk-尾部的空上下文行) | 补丁生成器 `trimEnd` 吃掉 hunk 尾部空行 | 工具缺陷 |
| [19](#19-只靠扩展运行时设主题启动时有蓝色闪帧) | 只靠扩展运行时设主题 → 蓝色闪帧 | 时序 |
| [18](#18-守卫脚本依赖-js-yaml但-ci-那一步跑在-install-之前) | 守卫依赖 js-yaml，CI 里还没装 | 环境差异 |
| [17](#17-自检拿构建产物当未打补丁基线) | 自检拿构建产物当基线 | 夹具错误 |
| [16](#16-bash-的--续行在-powershell-里是语法错) | bash `\` 续行在 PowerShell 崩 | 环境差异 |
| [15](#15-单测用-pathjoinc--在-linux-上是目录名) | `path.join("C:")` 跨平台错 | 环境差异 |
| [14](#14-书房-webview-的-dom-是空的--已撤销这是误判) | 书房 webview「DOM 为空」= 测错层级（**已撤销**） | **测量失误** |
| [13](#13-受限模式下扩展完全不激活) | 受限模式扩展不激活 | 静默失效 |
| [12](#12-图标全变成空方块) | 图标变空方块 | 静默失效 |
| [11](#11-主题从未激活) | 主题从未激活 | 静默失效 |
| [10](#10-首启动是英文第二次才中文) | 首启动英文 | 时序 |
| [9](#9-powershell-会把-utf-8-中文写坏) | PowerShell 写坏 UTF-8 | 环境差异 |
| [8](#8-git-commit--m-带反斜杠路径被解析坏) | `git commit -m` 带反斜杠 | 环境差异 |
| [7](#7-用-fetch-连-localhost-cdp-假性-econnrefused) | fetch 连 CDP 假性失败 | 验证失误 |
| [6](#6-杀进程后立刻启动新进程直接退出) | 单实例锁未释放 | 验证失误 |
| [5](#5-主题变量挂在-monaco-workbench-上不是-root) | 主题变量读 `:root` 为空 | 验证失误 |
| [4](#4-固定-sleep-等窗口必然偶发失败) | 固定 sleep 等窗口 | 验证失误 |
| [3](#3-判据只认一种字符串形态源码编译产物json-各不同) | 判据只认一种形态 | 守卫缺陷 |
| [2](#2-正则匹配补丁时命中删除行得出相反结论) | 正则命中删除行 | 守卫缺陷 |
| [1](#1-改运行时-workbenchdesktopmainjs-会弹安装损坏) | 改运行时产物弹完整性警告 | 验证失误 |

---

## 40. 补丁校验重复下载已检出的上游源码遇到限流

CI 运行 47659256676 的校验报 `Error: 下载失败 src/main.js: 429`，尽管同一上游源码已检出。守卫从 raw.githubusercontent.com 再次下载基线，多出一次会被限流的外部依赖。

在 CI 中从上游仓库 Git HEAD 读取补丁前的文件，不能读取已被补丁修改的工作树。无 node_modules 的离线自检覆盖工作树已修改、HEAD 被破坏、恢复及再次破坏，确保校验仍能双向识别问题。

## 39. 特殊章节标题导致解析失败并暴露覆盖风险

旧模板写入 `title: 第一章: 来信`，真实解析器报错 `YAMLException: incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line at line 2, column 11:`。作品扫描会跳过解析失败的章节，原先按已解析章节计算新文件名的逻辑可能选中已有文件。

标题、卷名和视角使用合法 YAML 字符串序列化。创建章节时检查目录里的已有文件，并使用独占创建保护检查与写入之间的并发变化。回归测试同时覆盖特殊字符、扫描跳过无效章节、同名文件和并发创建时保留原稿。

## 38. 复用向量时带回了旧章节元数据

**现象**：正文保持原样时，修改人物标签后增量更新，旧标签仍可命中，新标签查不到。

**根因**：`VectorIndex.sync` 在正文哈希相同时直接重用旧 `Chunk`，把上一次的元数据一并保存。

**修复与验证**：使用当前片段的元数据和原向量构建索引记录。回归测试验证旧标签无命中、新标签可以命中，且该片段没有重复计算向量。
## 35. Windows 冷构建耗时主要在符号改名

**现象**：Windows CI 运行 [46855555253](https://github.com/pmcg125/novelpad/actions/runs/46855555253) 的依赖安装用 9 分 15 秒，Gulp 用 36 分 34 秒。日志里 `[mangler] Starting prepare rename edits` 到 `Done preparing edits: 3551 files` 用 27 分 56 秒。

**根因**：上游 `compile-build` 在完整 TypeScript 编译前还会计算导出名和私有字段的重命名，以减小成品。缓存 Yarn 下载无法避开这段耗时。

**正确做法**：VS Code 1.85.0 已有供 PR 使用的 `disableMangle` 选项。只有 Windows 试用分支启用它，正式构建沿用原设置。通过完整的 Gulp 编译、真机验收和 ZIP 体检后再缓存壳，Yarn 下载缓存按上游锁文件独立管理。

**怎么防**：缓存键分开记录编译模式；编译补丁用 1.85.0 的真实上游文件验证，并分别运行开关两种路径。壳验收判据覆盖符号保留与改名后的两种产物。

**实测**：[CI 47134714544](https://github.com/pmcg125/novelpad/actions/runs/47134714544) 的试用壳冷构建通过。Windows job 从 47 分 05 秒降到 14 分 05 秒，Gulp 从 36 分 34 秒降到 5 分 23 秒。缓存接口已看到两个新增缓存，首轮节省的时间来自冷构建阶段。

---

## 34. 续写探针把 Windows 盘符大小写当作不同文件

**现象**：隔离桌面壳的续写探针报 `timed out: writing opened`，扩展宿主实际已记录工作区的 `chapters/001.md` 为活动编辑器。

**根因**：Windows 扩展 API 返回小写盘符，测试从临时目录生成的是大写盘符，按原始字符串比较会误报。

**正确做法**：在 Windows 按文件路径语义比较，成功打开后再校验光标和可见首行。用真实键盘操作触发持久化，程序化设置光标在上游归为 `Command`，不代表作者写到了该位置。

**怎么防**：运行探针时同时检查扩展宿主的活动文档、光标与视口。桌面壳探针已在实际章节恢复中验证这三个值。

---

## 33. 调试端口就绪时，页面还没有 DOM

**现象**：启动隔离的 Windows 试用包时，调试端口已经返回工作台页面，
第一次 CDP 求值仍读到 `document.documentElement === null`。

**根因**：渲染进程先开放调试连接，页面结构稍后才创建。读取 `document.body.innerText`
或 `document.documentElement.lang` 之前需要等 DOM 就绪。

**怎么防**：首启动探针在 DOM 未就绪时返回空结果并继续轮询。探针内部出现真正的
JavaScript 异常时，记录异常而不是当作页面仍在加载。轮询和最终判断共用书房布局条件。

---

## 32. 消费者类型检查读到过期的 core 声明文件

**现象**：`pnpm --dir packages/extension typecheck` 报 `src/copilot/chat-view.ts(102,9): error TS2554: Expected 3 arguments, but got 4.`

**根因**：扩展从 `@novelpad/core` 的 `dist/index.d.ts` 取类型。core 源码已新增 `askQuestion` 的第四个 options 参数，但被 `.gitignore` 排除的 `dist` 还留着旧声明。

**正确做法**：先运行 `pnpm --dir packages/core build`，再运行 extension 类型检查。生成新声明后，消费者类型检查通过；不应删掉调用方需要的 `history`、`signal` 和 `timeoutMs`。

**怎么防**：改 core 公共 API 后按依赖顺序构建 core，再检查 extension；确认报错签名来自当前导出声明，避免把旧 `dist` 当成源码契约。

---

## 31. 只改默认主题名没有覆盖启动配色

**现象**：隔离的旧 Windows 壳在编辑区采到 `#1e1e1e → #1f1f1f → #201f1c`。
等界面稳定后读颜色只会看到最后一个值。

**根因**：Electron 在工作台加载前先取窗口背景，工作台等主题文件时又有自己的
临时颜色表。`ThemeSettingDefaults` 只改名字，两个阶段仍会使用上游配色。

**正确做法**：`apply.mjs` 从主题 JSON 生成壳的启动配色，由原生窗口和工作台共用。
平台负责默认跟随系统和高对比度，旧壳的兼容写入保留在扩展里。隔离壳模拟深色、
浅色时，禁用扩展入口代码仍从首屏起分别使用夜墨、宣纸。完整新产物仍待验收。

**怎么防**：在首启动验收读取启动阶段与工作台构造时的颜色记录，再和最终主题比较。
只把启动背景改回 `#1f1f1f` 的反向验证会令该项失败，最终主题仍通过。
Gulp 按上游 `.nvmrc` 使用 Node 18，之后的 CDP 验收使用提供 WebSocket 的 Node 22。

扩展清单的图标路径有效也可能只指向 1×1 占位 PNG。替换后应检查 VSIX 内图片尺寸，避免把桌面壳图标的存在误当成扩展图标已经交付。

VS Code 1.85.0 的正式 Gulp 任务会先清理 `out-build`。此前扩展更新也触发完整 Windows 构建，最近一次 Windows 任务约 39 分钟。缓存先保留嵌入扩展之前的壳副本，再等首启动和 ZIP 体检通过才写入，避免复用旧扩展或未通过验收的壳。

CI 显示 Windows 产物成功上传后，本机下载仍多次遇到 TLS 握手和读取超时。未下载完的 ZIP 缺少中央目录，不能作为试用底座。续传得到完整 ZIP 后，先体检原包，再验证嵌入新版扩展后的试用包。

GitHub Actions 下载包是两层 ZIP。官方 SHA-256 对应外层，应用文件及其完整性校验在内层。用户下载完成后先核对外层哈希，再提取内层并做产物体检。加入示例和说明后需再次验证最终 ZIP。

书房新增卡片时，漏转义的内层模板插值被 TypeScript 当成扩展端表达式，报 `Cannot find name 'd'`。修正外层字符串中的反引号和插值转义后，类型检查和执行生成的 Webview 脚本都应通过，两种检查分别覆盖扩展端和页面端。
跨重启验证要使用同一份隔离配置并确认前一个进程退出，才能测到工作区状态落盘。Windows 实测还检查了两种主题下卡片有标题、按钮位于视口内，再触发真实点击。

---

## 30. 用实体 ID 里也会出现的分隔符拼接再拆分图边

**现象**：加载示例作品后调用 `buildGraph`，返回的 16 条边中有一条同场边的
两个端点都不在 11 个节点的集合中；界面效果未实测。

**根因**：同场边用 `-` 拼接两个实体 ID 作键，生成边时又按 `-` 拆分；实体 ID
自身可以含有 `-`，因此无法还原原来的两个 ID。当前源码与现有 `core/dist`
产物 source map 中对应源码一致。

**正确做法**：保留结构化的实体 ID 对，或使用可无歧义还原的键；这项修复尚未做。

**怎么防**：验证每条图边的两个端点都存在，测试覆盖带分隔符的 ID 和会产生
相同拼接字符串的不同 ID 对。

---

## 29. 联调凭据写进 Git 跟踪的交接文档

**现象**：`docs/HANDOFF.md` 的联调记录曾含疑似真实 API 凭据明文；
`git ls-files -- docs/HANDOFF.md` 确认该文件被跟踪，当前本地提交中也有该内容。
工作区明文已移除，但本次读取曾使凭据出现在工具输出中。凭据是否有效及完整
暴露范围尚未验证。

**根因**：将联调凭据直接记入受 Git 跟踪的交接文档。产品代码将密钥存入
SecretStorage，不能保护另行写进仓库文档的明文。

**正确做法**：把该凭据按泄露处理，及时撤销或轮换；工作区明文已移除，仍需根据
仓库协作情况处理 Git 历史。只改当前文件不会清除已经提交的内容。

**怎么防**：交接文档只记配置方式与占位符，密钥放入安全存储；提交和推送前
检查待提交内容是否包含凭据。清理完成前不要推送受影响的提交。

---

## 28. 把「进程创建慢」误判成磁盘 / 句柄问题

**现象**：`core` 的 `version` 测试大面积失败，报 `EPERM: Permission denied`,
删临时目录删不掉。失败的目录检查过是 **0 KB 空目录**。

**我先后给出的错误判断**（都是推测，没有实测）：

1. 「磁盘只剩 9.3 GB，git 写不下」→ 清理到 10.7 GB，仍然失败
2. 「Temp 里 112 个残留目录拖慢了」→ 全清掉，仍然失败
3. 「有进程占用，删不掉」→ 实际是我自己的 `-ErrorAction SilentlyContinue`
   吞掉了错误，根本没有占用

**真正的根因**（实测出来的）：

```
git --version    中位 204ms      cmd /c echo      132ms
node --version   中位 132ms      写 1MB 文件        5ms
```

**任何 exe 的 spawn 都要 130–200ms，而磁盘 IO 只有 5ms。** 瓶颈是
**进程创建**，不是磁盘、不是句柄、不是并发。

后果链条：

```
每个 git 调用 ~200ms × 每个测试几十次
→ merge.test.ts（60 例）耗时 359 秒
→ vitest 默认 testTimeout 5 秒
→ 超时 → afterEach 的 rmSync 被打断 → EPERM（目录内容已删，只剩空壳）
```

**为什么这次特别难查**：`EPERM` 这个错误码把人的注意力引向「权限 / 占用 /
磁盘」，而真正的原因是**慢**。慢导致的超时又伪装成清理失败。

**正确做法**：

1. 先量单次操作耗时，别猜。`git --version` 超过 50ms 就说明环境有问题
2. 对照一个非 git 的 exe（`cmd`、`node`）——如果它也慢，就不是 git 的问题
3. 对照一次纯磁盘操作（写 1MB 文件）——如果磁盘很快而 spawn 很慢，
   就是进程创建（Defender 实时扫描 / 应用控制策略）
4. 修法：`vitest.config.ts` 加 `testTimeout: 30_000`（真实 git 用例），
   清理函数对 `EPERM` 重试

**怎么防**：项目文档里应该记一条环境基线（「core 全量约 225 秒」）。
实测值偏离基线 10 倍时，**先怀疑环境，再怀疑代码**。

**推广**：错误码会误导排查方向。`EPERM` 让人查权限，`ETIMEDOUT` 让人查网络，
但真正的因果可能是「A 太慢导致 B 超时导致 C 报错」。看到这类错误先问：
**这条链上的每一环，我量过吗？**

---

## 27. 用惰性 getter 当执行前提，RAG 从未真正生效

**现象**：续写的提示词里应该有「翻了一下设定本和旧稿，找到这些相关段落」，
但实际从来没有这一段。没有任何报错，单测也全绿。

**根因**：

    // continue.ts
    if (c.get("novelpad.rag.enabled") && this.rag?.isIndexed) { ... }

    // manager.ts
    get isIndexed(): boolean {
      return !!this.index && this.index.size > 0;
    }
    async ensure(): Promise<VectorIndex | undefined> {
      if (this.index) return this.index;
      ...
      this.index = VectorIndex.load(file, this.embedding);   // ← 只有这里赋值
      return this.index;
    }

`this.index` 是**惰性**的：只有调过 `ensure()` 才会被赋值。而
`isIndexed` 是同步 getter，读的是这个字段。于是：

    首次续写 → isIndexed === false → 整段 RAG 被跳过
    永远没人调 ensure() → index 永远是 undefined
    → RAG 一次都没跑过

这是**自锁**：守门函数依赖的字段，只有守门函数放行之后才会被初始化。

**正确做法**：不要在调用前用「准备好了吗」做闸门，直接调用——
`search()` 内部会 `ensure()`，索引不存在时返回空数组，本身是安全的。

    改成：if (rag) { const hits = await rag.search(...); }

**怎么防**：凡是「先判断能不能用、再调用」的写法，检查那个判断读的
状态是否需要被调用的函数来初始化。典型的自锁组合：

    同步 getter  ←→  异步 ensure()
    缓存字段      ←→  懒加载函数

单测抓不到：单测直接调 `search()`，绕过了闸门。真机也抓不到：没有报错，
只是少了一段 prompt。**只能靠读代码时问一句「这个 flag 由谁设置」**。

---

## 26. 插入正文把 AI 的「对话腔」写进了稿子

**现象**：真机联调时让 Copilot「帮我写一小段：沈默推门进来，带一把伞」，
回答里既有正文也有作者对话：

   这一段可以这么起手，你回头自己顺进第一章里——
   门轴先响了一声，很轻，像被人用肩膀顶开的……
   **小提醒**：雨夜、伞、旧主，这几样跟他「清风茶馆旧主」的身份是搭的；
   但稿子里最好别让他一进门就解释来意，压着写。

点「插入正文」，**整段（含「小提醒」）全进了 001.md**。

**根因**：聊天是「交谈」，模型按对话习惯先说一句、再给正文、末尾加建议。
我把整个 `answer` 当作正文插入了。

这不是排版问题，**是产品底线问题**——正文里混进对话腔，作者可能写到
第三章才发现，而且这些字会被当成他自己写的（时间线里是正文改动）。

**正确做法**：

1. 提示词里要求「写一段正文时，正文必须单独放进 ``` 代码块，块外只写说明」。
2. 插入时用 `extractInsertable()` 只取围栏内容；没有围栏才整段返回
   （润色的场景就是要整段）。
3. 有多个围栏取最长的一块（模型会给多个示例）。

真机复验三轮对比：

| 轮次 | 插入内容 | 位置 |
|---|---|---|
| 1 | 含「这么起手试试」「小提醒」 | frontmatter 里 |
| 2 | 纯正文（围栏提取生效） | frontmatter 里 |
| 3 | 纯正文 | 正文区（修了位置） |

**怎么防**：`chat-rules.test.ts` 10 例断言住「建议不能进正文」。
这类错误不抛异常，只能靠断言。

---

## 25. 点聊天面板时 `activeTextEditor` 变成 undefined

**现象**：作者刚写完一段，点聊天里的「插入正文」，弹出「先打开一章正文，
再插入」——但那一章明明就开在旁边。

**根因**：`vscode.window.activeTextEditor` 跟着**焦点**走。点击 webview
时焦点转移到面板，`activeTextEditor` 立刻变成 `undefined`。

我原来写的是：

    const editor = vscode.window.activeTextEditor;
    if (!editor) return void vscode.window.showWarningMessage("先打开一章正文");

于是「点插入」这个动作本身就把要插入的目标弄丢了。

**正确做法**：在 `onDidChangeActiveTextEditor` / `onDidChangeTextEditorSelection`
时**提前记住**最后一个作品内 markdown 编辑器与光标位置（`rememberEditor`）；
插入时优先用当前活跃的，否则回落到记住的那个。

顺带修了第二个问题：光标在 frontmatter 里时插入会写坏 YAML 头
（`title:` 和 `order:` 之间），章节解析整个失败，看起来像「文件丢了」。
`safeInsertPosition()` 把它挪到第二个 `---` 之后。

**怎么防**：凡是「点击某个 UI 之后还要用 `activeTextEditor`」的地方，
都要问一句「点的时候焦点还在编辑器上吗」。焦点会变的场景：webview、
terminal、输出面板、quick pick。

---

## 24. 守卫查得到「色在 JSON 里定义」，查不出它不是上游注册表真 ID

**现象**：聊天面板给停止按钮写了 `background: var(--vscode-errorBackground)`。
`check-themes.mjs` 13 项**全绿**，但真机探针读出来是 `rgba(0, 0, 0, 0)` ——
按钮背景透明，红字浮在面板上，几乎看不见。

**根因**：`check-themes.mjs` 第 148 行的判据是「源码引用的 id 在主题 JSON 的
`colors` 里有键」。我为了过守卫，往生成器加了 `"errorBackground": t.error + "40"`，
于是 JSON 里有了这个键，守卫给绿。**但守卫不校验这个 id 是不是上游颜色注册表
认识的色。**

拉 1.85 的 `colorRegistry.ts` 核实：它注册了 221 个 id，里面有
`errorForeground`、`inputValidation.errorBackground`，**唯独没有顶层的
`errorBackground`**。上游不认识的 id，主题 JSON 写了也不会被注入成
`--vscode-*` CSS 变量；webview 里引用一个不存在的变量 → 透明。

这和 #11（未定义→transparent）是同一失效形态，但 #11 的守卫能抓到「没定义」，
抓不到「定义了个上游不认识的」。

**为什么 tsc / esbuild / 单测 / check-themes 全没拦住**：变量名是 CSS 字符串，
编译器和 JS 测试都不解析；check-themes 只比 JSON 键，不比上游注册表。只有
真机 `getComputedStyle` 能定论。

**正确做法**：用上游真实注册 id。停止按钮改用 `inputValidation.errorBackground`
（淡红底）+ `inputValidation.errorForeground`（红字），与顶部黄条用的
`inputValidation.warning*` 同族、风格一致。真机复验：常态 `rgb(92,184,166)`，
stop 态 `rgba(229,88,107,0.15)` + `rgb(229,88,107)`，全部命中 NovelPad 定义值。

**怎么防**：

1. 用颜色前先确认它在 `colorRegistry.ts` 里注册过。`registerColor` 用**单引号**，
   写正则别用双引号（我第一次匹配 0 个就是这个原因，差点误判「整个文件没注册色」）。
2. 拿不准就**真机探针**：往 webview 注入一个 `background: var(--vscode-xxx)`
   的隐藏元素读 computed。透明 = 变量没注入 = id 不存在。这是唯一可靠的判据。
3. 可选：把 check-themes 升级成「引用的 id 必须在上游注册表里」——但需要
   `colorRegistry.ts`（CI 有上游源码时才能跑），本地只能靠探针。

**推广**：「在产物里加一个键让守卫变绿」是反模式。守卫查的是 A（键存在），
真正的契约是 B（上游认识这个 id）。当 A 满足而 B 不满足时，要么补强守卫查 B，
要么用真机验证 B——绝不能因为 A 绿了就以为对了。

---

## 23. 把 JS 嵌在 TS 模板字面量里，tsc 查不出语法错

**现象**：`chat.ts` 写完，`tsc --noEmit` 第一次直接报
`TS1160: Unterminated template literal`（裸反引号终止了模板）。修掉反引号后
tsc 通过、esbuild 构建成功、207 单测全绿——但我自己写的 `verify-chat-html.mjs`
抽出 `<script>` 用 `new Function` 编译时报 `Unexpected string`。根因是 `esc`
函数里的 `"\""`：经模板求值塌成 `"`，注入 HTML 后变成 `"""`（未闭合字符串）。
**这个 tsc 和 esbuild 都不报**，只有把字符串真正当 JS 编译一遍才暴露。

**根因**：webview 的 JS 是写在 TS 的**模板字面量**里的（`` return `<!DOCTYPE html>...<script>...` ``）。
`tsc` 把整个模板当**字符串**，里面的 JS 语法它根本不解析。两类坑：

1. **裸反引号**终止外层模板：markdown 正则里的 `` /```/ `` 直接让模板提前结束
   （编译期会报 `TS1160 Unterminated template literal`，这个至少能抓到）。
2. **`\"` 在模板里塌成 `"`**：`{"&":"...", "\"":"&quot;"}` 里的 `\"` 经模板求值
   变成 `"`，注入 HTML 后变成 `"""` —— 一个未闭合的字符串。**这个 tsc 完全不报**，
   esbuild 也不报，只有浏览器解析到才炸。

第 2 类最阴险：源码看起来「转义了」，实际转义层级不对。

**正确做法**：模板字面量里的内嵌 JS 不要出现裸反引号（用 `\\x60`，输出字面
`\x60`，注入 HTML 后在 JS 正则里正好是反引号），也不要用 `\"`（HTML 属性
字符串里直接写 `"`，或改写逻辑避开）。`esc` 函数最终写成两次 replace，
绕开对象字面量里的引号地狱：

```js
function esc(s){ return (s||"").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])).replace(/"/g, "&quot;"); }
```

**怎么防**：`verify-chat-html.mjs` 守卫——把模板求值成真实 HTML，抽出
`<script>`，用 `new Function(js)` **编译一遍**（不执行）。语法错当场抛。
顺带核对视图 `postMessage` 的 type 与宿主 `onMessage` 分支是否一一对应
（协议错位也是静默的：视图发了、宿主没接，不报错只是没反应）。

**推广**：凡是「一段代码被当成字符串嵌进另一段代码」的地方（webview HTML、
argv 模板、生成器产出的 JS），外层编译器都不会校验内层语法。必须专门
抽出来编译 / 求值验证。这和 #3（判据要认全三种字符串形态）是同一类根因：
**转义层级**。

---

## 22. 三块 AI 功能只有 mock 验证，却标了「完成」

**现象**：`STATUS.md` §3 里 M3 Copilot / M4 RAG / M5 图谱全标 ✅，
命令、快捷键、Code Action、AI 分账都在。但整个仓库找不到任何一次
「对着真模型跑通」的记录。

**根因**：单测里真实 API 用例全被 `describe.skipIf(env !== "1")` 默认跳过：

    copilot.test.ts    21 tests | 3 skipped
    embedding.test.ts  11 tests | 2 skipped
    decision.test.ts   11 tests | 4 skipped

跑 `vitest run src/copilot src/embedding src/decision src/graph` 得到
「45 passed / 9 skipped」——看起来全绿，实际 9 个最关键的用例一个没跑。
e2e 脚本里也备好了同样的跳过逻辑。

**为什么会漏**：✅ 是照「代码写完了 + 单测绿了」打的。而 skip 的用例
在报告里只是一行灰字，混在 passed 里完全不显眼。这类「默认跳过」的
测试越多，绿的含金量越低。

**正确做法**：
- 有凭据时跑 `NOVLEPAD_LLM_TEST=1` / `NOVLEPAD_EMBED_TEST=1` /
  `NOVLEPAD_DECISION_TEST=1`，一次把三条链路验完
- 没凭据时，至少验「缺配置时的行为」——那是纯本地可验的

**怎么防**：里程碑打 ✅ 前先问「这条结论的证据来自 mock 还是真服务」。
真实服务不可得时，状态应写成「已实现，未联调」，不要写 ✅。

---

## 21. 默认主题名差一个字符 → 静默回退蓝色
**现象**：把平台默认主题改成 `'夜墨 · NovelPad Ink'`，界面还是蓝色，
不报错，扩展列表里两个主题都正常。

**根因**：`ThemeSettingDefaults` 里的字符串必须与 `themes/*.json` 的
`name` **逐字相同**。差一个字符（比如间隔号用 `U+00B7` 还是 `U+30FB`，
肉眼完全一样），上游认为「主题不存在」，回退到内置主题。

上游其实有 `errorMessage: "Theme is unknown or not installed."`，但那条
只在用户**手动改设置**时弹；作为**默认值**失效时完全静默。

**正确做法**：用 `check-theme-defaults-match.mjs` 守卫，逐字比对 +
失败时打印首个差异字符的 Unicode 码点。

**怎么防**：任何「用字符串名字引用另一个资源」的地方都要加这类守卫
（主题名、语言包 locale、命令 ID、设置键）。

---

## 20. 补丁生成器 `trimEnd` 吃掉 hunk 尾部的空上下文行

**现象**：`git apply --numstat` 报 `error: corrupt patch at ...:119`，
但补丁看起来完全正常。

**根因**：生成补丁时用 `rel.trimEnd()` 处理 `git diff` 输出。git 的
**上下文行以单个空格开头**；当 hunk 最后一行恰好是空行（内容就是一个
空格）时，`trimEnd` 把它变成空字符串，导致 hunk 声明的行数与实际内容
不符。

只在「hunk 尾部是空行」时触发——之前三个文件都没碰到。

**正确做法**：只去掉尾部换行 `rel.replace(/\n+$/, "")`，不要 `trimEnd`。

**怎么防**：生成补丁后必须真跑 `git apply`（不能只 `--numstat`）。

---

## 19. 只靠扩展运行时设主题，启动时有蓝色闪帧

**现象**：用户报「先默认蓝色，等插件进来再变成夜墨宣纸」。

**根因**：时序是

    渲染首帧 → 平台默认主题（Default Dark Modern，蓝色）
    扩展激活 → applyShellTheme 写 settings → 重绘成夜墨

中间那段蓝色必然出现。如果扩展没激活（受限模式/激活失败/用户禁用），
就永远停在蓝色。

**正确做法**：改 `ThemeSettingDefaults`（平台级默认值），编译期生效，
不依赖扩展运行时。扩展只负责「跟随系统」这个开关。

**怎么防**：凡是「用户第一眼看到的」东西，都要问「它依赖什么先启动」。
默认值层面的东西改默认值，不要在运行时补救。

**排查陷阱**：我第一次验证时采样太晚（端口就绪后才开始读），看到的
已经是夜墨，误判为「没问题」。要从端口就绪起**连续采样**才看得到闪帧。

---

## 18. 守卫脚本依赖 js-yaml，但 CI 那一步跑在 install 之前

**现象**：CI 报「找不到 js-yaml。先 pnpm install」。

**根因**：`patch-check` 为了秒级出结果，把所有零依赖静态检查放在
`pnpm install` **之前**。而我新加的脚本用 `js-yaml` 解析 workflow。

**正确做法**：手写极简扫描器（按缩进切 job→step→run），彻底去掉依赖。
或者把这一步挪到 install 之后。

**怎么防**：新增检查脚本时先问「它在 CI 哪一步跑、那时依赖装了吗」。
验证方法：把脚本复制到**无 node_modules** 的临时目录跑一遍。

---

## 17. 自检拿构建产物当「未打补丁」基线

**现象**：`verify-shell-defaults-selftest.mjs` 在本地过，CI 必挂。

**根因**：CI 产物是 `apply.mjs` 改源码 → gulp 编译出来的，**本身就是
打过补丁的**。而自检第一句断言「未打补丁必须红」——前提不成立。

**正确做法**：用**合成最小夹具**（几十行假文件），不依赖真实产物。
判据只看那几处文本，合成样本足够且完全确定。

**怎么防**：自检的夹具必须能在任意环境复现，不能依赖「某个阶段的产物」。
判断方法：把夹具逻辑写成纯数据，不读外部文件。

---

## 16. bash 的 `\` 续行在 PowerShell 里是语法错

**现象**：CI 里 gulp 编译成功（30 分钟），然后在「内置中文语言包」
一步挂掉：

    ParserError: ...ps1:3
       3 |   "VSCode-win32-x64/resources/app" \
         |                                    ~
         | Unexpected token '\' in expression or statement.

**根因**：`windows` runner 默认 shell 是 **PowerShell**，它不认 `\` 续行。
同一个文件里 `打包` 那步正常，因为显式写了 `shell: bash`。

**正确做法**：命令写成单行（参数里没有需要续行的东西时），或显式
`shell: bash`。

**怎么防**：`check-workflow-shells.mjs` 守卫。判据关键在「**可能跑在
windows 上**」这个限定——只在 ubuntu 上跑的 job 用续行完全正常，判据
写宽了会误报，误报多了守卫会被无视。

---

## 15. 单测用 `path.join("C:")` 在 Linux 上是目录名

**现象**：本地 206 项全过，CI 上 205 过 1 挂：

    expected '/home/runner/work/...' to be 'C:/fake/resources/app'
    Received: '/home/runner/work/novelpad/novelpad/packages/extension/C:/fake/...'

**根因**：Windows 上 `"C:"` 是盘符，Linux 上只是普通目录名，`path.join`
当相对路径拼。

**正确做法**：用 `os.tmpdir()` 造平台无关的绝对路径。

**怎么防**：扫全仓库 `path.join("C:` 与硬编码反斜杠路径。注意
`samePath` / `hostingProblem` 这类**职责就是兼容两种写法**的函数，
它们的测试用例含反斜杠是正常的，不要误改。

---

## 14. 书房 webview 的 DOM 是空的 —— **已撤销，这是误判**

**状态：本条的结论是错的。书房一直正常工作。**

**原始记录**：书房 iframe 存在（600×681、`ready`），CSP 正常，
`<script type="module">` 有 37KB 内联代码，但读出来
`rootHtmlLen: 0`、`buttonCount: 0`、`acquireVsCodeApi: undefined`。

**真实原因：测错了 iframe 层级，不是产品缺陷。**

VS Code 的 webview 是**双层 iframe**：

```
页面 .part → iframe.webview           ← vscode-webview://.../index.html（host 加载页）
                                  └─ iframe#active-frame   ← 用户写的 HTML（书房）
```

`/json/list` 里的 `type: "iframe"` target 指向的是**外层 host 页**。
它的 body 只有两个元素：一个 `<script>` 和一个 `<iframe id="active-frame">`。
`acquireVsCodeApi` 在外层当然不存在——它是注入到**内层**的。

**正确的测法**：

```js
// 连上 webview host 的 CDP target 后
const af = document.getElementById('active-frame');
const d = af.contentDocument;          // 同源（都是 vscode-webview://）
d.body.innerText;                       // 190 字，书房内容
d.querySelectorAll('button').length;    // 6 个按钮
typeof af.contentWindow.acquireVsCodeApi; // "function"
```

实测结果（2026-11-28 23:20，真机 + 真产物 + 真作品）：

```json
{
  "ready": "complete",
  "totalEls": 55,
  "textLen": 190,
  "text": "晚上好 《雨夜》1,060 字 · 3 章 … 写新一章 看人物关系 云端备份 设置",
  "buttons": 6,
  "rootHtmlLen": 2341,
  "acquire": "function"
}
```

截图也印证：书房渲染了问候语、书名、字数、进度环、未完成章节列表、4 个按钮。

**这条坑真正该记的教训**：**「测不到」不等于「没有」。**

上一轮把「我在这一层读不到」直接写成了「DOM 是空的」，还列进了 P0
待修清单。如果不是这次重新看一眼截图，它会一直躺在待办里，未来某个
时候有人花半天去修一个不存在的 bug。

判定「某处渲染失败」之前必须满足至少两条：
1. 截图上看不见
2. 换一个层级 / 换一种读取方式仍然读不到
3. 控制台有报错

只有一条（尤其只有「我读不到」）时，先怀疑自己的测量方法。

---

## 13. 受限模式下扩展完全不激活

**现象**：界面「像没做皮肤」——主题、书房、栏宽全都不跑。
`exthost.log` 里连 `novelpad.novelpad` 那一行都不出现，**也没有任何错误行**。

**根因**：`package.json` 缺 `capabilities.untrustedWorkspaces`，上游
`extensionManifestPropertiesService.ts:185` 的默认处理是 `return false`。
而 VS Code 打开任何未被信任的文件夹都处于受限模式。

**正确做法**：

```json
"capabilities": {
  "untrustedWorkspaces": { "supported": true, "description": "..." },
  "virtualWorkspaces": false
}
```

**怎么防**：`verify-defaults.mjs` 守卫（类型规则：只接受
`true`/`false`/`"limited"`，`limited` 必须带 description）。

---

## 12. 图标全变成空方块

**现象**：活动栏图标全是方块，但 `document.fonts.check('16px codicon')`
返回 `true`（字体本身正常）。

**根因**：皮肤里「UI 字体只落在文字上」那条规则选中了
`.monaco-workbench .part`——这是活动栏/侧栏/面板这些**大容器的公共类**，
图标就住在里头。容器上的字体会被所有子元素继承，`\eaxx` 码位被当普通
字符渲染。

旁边那句 `font-family: inherit` 想救图标，但那只是继续继承被污染的字体。

**正确做法**：只给真正承载文字的元素设字体（monaco-list / 输入框 /
按钮 / 菜单 / 状态栏 / 标题栏），并给 `.codicon` 补一条特异性足够的
规则显式保住图标字体。

**怎么防**：CDP 读每个图标的 `getComputedStyle(el).fontFamily`，
应该是 `codicon`。别靠截图——截图里「空方块」和「图标缺失」长得一样。

---

## 11. 主题从未激活

**现象**：皮肤 CSS 加载正常（33 条规则），`body class="novelpad"` 也对，
但界面是默认深色。CDP 读 `--vscode-editor-background` 是 `#1f1f1f`。

**根因**：`contributes.themes` 只是把主题「登记」进列表，**不会设成
默认值**。没有激活的主题，皮肤里所有 `var(--vscode-*)` 取的都是默认值。

**正确做法**：壳内首次启动写 `window.autoDetectColorScheme` + 两个
preferred 主题（可用原生 autoDetect 持续跟随系统）。

**更彻底的做法**：改 `ThemeSettingDefaults`（见 #19）。

**怎么防**：CDP 读 `--vscode-editor-background`，不能只看「CSS 加载了」。

---

## 10. 首启动是英文，第二次才中文

**现象**：`--locale=zh-cn` 且语言包已放进 `extensions/`，但第一次启动
全英文，第二次才中文。

**根因**：上游有两处「读的时候文件还不存在」，都在 app ready 之前：

- `argv.json`：`readArgvConfigSync()` 在 ENOENT 时**当场生成却不回填**，
  返回 `{}` → `locale=undefined`
- `languagepacks.json`：由工作台启动后扫描扩展才写

**正确做法**：单一 bootstrap 插在 `configureCommandlineSwitchesSync(args)`
**之前**（那一刻 `userDataPath` 还没声明，要用 `getUserDataPath(args, ...)`
自己算），同时补两份文件。

**怎么防**：`verify-first-run.mjs` 真机验收；删掉 `argv.json` 模拟全新安装。

---

## 9. PowerShell 会把 UTF-8 中文写坏

**现象**：用 PowerShell 的 `Set-Content` 或 `Out-File` 改文件，中文变乱码。
实测一次坏了 46 处。

**正确做法**：改文件一律用编辑工具（`write` / `edit`）。
需要脚本处理时写成 `.mjs` 再执行。

---

## 8. `git commit -m` 带反斜杠路径被解析坏

**现象**：`git commit -m "... path.join(\"C:\", ...) ..."` 报
`fatal: Invalid path '/fake'`。

**正确做法**：提交信息先写成 UTF-8 文件，用 `git commit -F file`。

---

## 7. 用 `fetch` 连 localhost CDP 假性 ECONNREFUSED

**现象**：轮询 CDP 端口时报 `fetch failed`，但同一端口用 PowerShell
`Invoke-WebRequest` 是通的。

**根因**：undici 在慢启动场景下的连接复用/代理处理问题。

**正确做法**：用 `http.request` + `127.0.0.1`。

---

## 6. 杀进程后立刻启动，新进程直接退出

**现象**：端口永远不开，看着像端口问题。

**根因**：Electron 单实例锁未释放。

**正确做法**：杀进程后轮询确认进程数真的归零再启动。

---

## 5. 主题变量挂在 `.monaco-workbench` 上，不是 `:root`

**现象**：读 `getComputedStyle(document.documentElement).getPropertyValue('--vscode-editor-background')`
返回空字符串，误判「主题没生效」。

**正确做法**：读 `.monaco-workbench` 的计算样式。

---

## 4. 固定 `sleep` 等窗口必然偶发失败

**现象**：固定睡 30 秒后 fetch，机器忙时报 `fetch failed`，五条判定全红，
看着像「补丁把应用弄坏了」。

**正确做法**：轮询到真能连上，而不是睡固定时间。等的是「能连上」这个
事实，不是「我认为够了」的时长。

---

## 3. 判据只认一种字符串形态（源码/编译产物/JSON 各不同）

**现象**：locale 判据在源码上过，在编译产物上永远红。

**根因**：同一内容三种写法：

    源码            '\t"locale": "zh-cn",'        单引号 + 字面 \t
    编译产物        "\t\"locale\": \"zh-cn\","    双引号 + 真 tab + 内层转义
    argv.json 成品  "locale": "zh-cn"             普通键值

**正确做法**：三种都认，或用结构匹配（先定位容器再看值）。

---

## 2. 正则匹配补丁时命中删除行，得出相反结论

**现象**：验证补丁时，脚本报「默认值还是蓝色」，但补丁明明改对了。

**根因**：补丁里同时有

    -COLOR_THEME_DARK = 'Default Dark Modern',
    +COLOR_THEME_DARK = '夜墨 · NovelPad Ink',

不加 `^\+` 约束的正则先匹配到**删除行**。

**正确做法**：只看新增行（`^\+` 且不是 `+++`）。

---

## 1. 改运行时 `workbench.desktop.main.js` 会弹「安装损坏」

**现象**：手工改产物里的 workbench 后启动，右下角弹
「NovelPad 安装似乎损坏。请重新安装。」

**根因**：上游有完整性校验（6 个文件的 md5），改了就对不上。

**正确做法**：真实构建里补丁在 gulp **之前**应用、checksums 在编译
**之后**计算，不会出现。手工验证时要记得这是测试产物，不是产品缺陷。

---

## 怎么新增一条

1. **现象**：用户/CI 看到什么（贴真实报错，不要转述）
2. **根因**：为什么会这样（不是「哪里改错了」，是「为什么会写错」）
3. **正确做法**：具体怎么改
4. **怎么防**：加了什么守卫 / 检查，或「无法自动化，只能靠人记住」
5. 更新顶部索引表
