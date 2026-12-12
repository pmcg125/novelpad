# 文档索引

> **这是所有文档的入口。** 长程开发中上下文会被压缩，靠记忆找文档必然
> 出错。找不到东西时先看这里，不要凭印象全局搜索。
>
> 维护规则：**任何新增文档都必须在这里登记**，否则等于不存在。

---

## 一、按「我想知道什么」找

| 你的问题 | 看这里 |
|---|---|
| 这个项目要做什么、为什么这么设计 | [PLAN.md](./PLAN.md) |
| 现在做到哪一步了、什么能用什么不能用 | [STATUS.md](./STATUS.md) |
| **本轮先改什么、怎样验证作者能日常使用** | [产品打磨计划](./PLAN-POLISH.md) |
| 本地模型下载、索引和 Windows 验收 | [LOCAL-MODELS.md](./LOCAL-MODELS.md) |
| 界面（皮肤/排版/书房）怎么设计的 | [PLAN-UI.md](./PLAN-UI.md) |
| 版本管理（时间线/批注/分支/托管）怎么设计的 | [PLAN-VERSIONING.md](./PLAN-VERSIONING.md) |
| 颜色、字体、间距、组件规范 | [DESIGN.md](./DESIGN.md) |
| 皮肤选择器对应上游哪些 DOM | [design/dom-map.md](./design/dom-map.md) |
| **踩过哪些坑、为什么会踩** | [LESSONS.md](./LESSONS.md) |
| **换人/换会话怎么接手** | [HANDOFF.md](./HANDOFF.md) |
| **AI 代理的工作流程** | [../AGENTS.md](../AGENTS.md) |

---

## 二、按「我要改什么」找

| 要改的东西 | 文件 |
|---|---|
| 产品定位、里程碑 | `docs/PLAN.md` |
| 打磨优先级、完成标准和 Windows 整包验收 | [PLAN-POLISH.md](./PLAN-POLISH.md) |
| 界面分层、书房 | `docs/PLAN-UI.md` |
| git 后端、快照、diff、合并 | `docs/PLAN-VERSIONING.md` |
| 主题色（**唯一正确改法**） | `packages/theme/scripts/build.mjs` |
| 皮肤 CSS | `packages/extension/media/workbench.css` |
| 主题激活 / 栏宽 | `packages/extension/src/features/shell-theme*.ts`、`measure*.ts` |
| 扩展入口 | `packages/extension/src/extension.ts` |
| 版本管理接入 | `packages/extension/src/features/version.ts` |
| 托管（GitHub 备份） | `packages/extension/src/features/host.ts` |
| 书房 | `packages/extension/src/views/studio.ts` |
| git 内核 | `packages/core/src/version/repo.ts` |
| 快照 / 主干 | `packages/core/src/version/snapshot.ts` |
| 远端 / 推送 | `packages/core/src/version/remote.ts` |
| 壳 overlay | `shell/overlay/` |
| 壳补丁 | `shell/patches/`（**003 由脚本生成，不要手改**） |
| 构建流程 | `.github/workflows/shell-build.yml` |
| 发布流程 | `.github/workflows/release.yml` |

---

## 三、脚本清单
### 构建

| 脚本 | 作用 | 依赖上游源码 |
|---|---|---|
| `shell/scripts/apply.mjs` | overlay + patches 应用到上游 | 是 |
| `shell/scripts/embed-extension.mjs` | 把 .vsix 塞进产物 | 否 |
| `shell/scripts/fetch-language-pack.mjs` | 下载语言包 + sha256 校验 | 否 |
| `shell/scripts/embed-language-pack.mjs` | 语言包内置 + 生成相对路径模板 | 否 |
| `shell/scripts/make-patch-003.mjs` | **从真实上游生成 003 补丁** | 是（下载） |

### 守卫（会红的检查）

| 脚本 | 查什么 | 零依赖 |
|---|---|---|
| `verify-patch-003.mjs` | 003 补丁可 apply + 语义正确（21 项） | 是 |
| `verify-shell-defaults.mjs` | 产物含三件默认值（信任/中文/主题） | 是 |
| `verify-shell-defaults-selftest.mjs` | 上面那个的判据自检（9 例） | 是 |
| `check-workflow-shells.mjs` | workflow 的 shell 跨平台安全 | 是 |
| `check-workflow-shells-selftest.mjs` | 上面那个的判据自检（8 例） | 是 |
| `check-theme-defaults-match.mjs` | 默认主题名与扩展主题名逐字一致 | 是 |
| `check-themes.mjs` | 主题色完整性（ThemeColor 都有定义） | 是 |
| `check-gate.mjs` | 构建闸门（7 种事件组合） | 是 |
| `verify-artifact.mjs` | 壳产物文件清单 + checksums | 是 |
| `verify-artifact-selftest.mjs` | 上面那个的判据自检（16 例） | 是 |
| `verify-defaults.mjs` | configurationDefaults 合法性 + 受限模式能力 | 是 |
| `check-css.mjs` | 皮肤选择器在上游真实存在 | **是**（需上游源码） |
| `check-fonts.mjs` / `check-font-coverage.mjs` | 字体分片完整性 / 字形覆盖 | 是 |
| `verify-first-run.mjs` | 全新与旧配置启动、中文菜单、首屏配色、书房入口及操作绑定 | 是 |
| `verify-chat-html.mjs` | Copilot 聊天面板 webview 的 HTML 语法 + 消息协议 | 是 |
| `check-novel-git.mjs` | 产品名 Novel git 一致性（旧名残留 / 写法 / 界面可见） | 是 |
| `check-novel-git-selftest.mjs` | 上面那个的判据自检（7 例，含改回重绿） | 是 |
| `check-docs.mjs` | 文档链接有效 + 索引完整 | 是 |

### 测试

| 脚本 | 作用 |
|---|---|
| `e2e-version.mjs` | 版本管理端到端（真实 git，61 项） |
| `probe-trunk.mjs` | 主干 / 托管链路探针（31 项） |

---

## 四、代码查询：CodeGraph 索引

**改了代码后建议重建索引**，否则查到的是旧内容：

```bash
codegraph init -y      # 建/重建（154 文件约 3 秒）
codegraph status       # 看统计
```

索引在 `.codegraph/`（已 gitignore，约 10MB）。

### 什么时候用它

| 场景 | 收益 |
|---|---|
| 「X 是怎么工作的」跨文件问题 | 一次调用拿到相关符号原文 + 调用路径 |
| 「改 X 会影响谁」 | 直接给 blast radius（调用方清单 + 有无测试） |
| 追一条跨 3+ 文件的调用链 | 不用自己串联，省上下文 |

### 什么时候不用

- 已经知道文件在哪，直接 `Read` 更快
- 精确的模式搜索（用 `grep`）
- 索引没覆盖的文件（如 `.mjs` 脚本改动后未重建）

### 已知限制

- 只索引代码，**不索引文档**
- 变量形式的函数（`const shell = () => {}`）可能查不到，要用 `grep` 兜底
- 删掉的文件会留在 `errors.log` 里（不影响使用）

---

## 五、CI 里的步骤 ↔ 脚本对应

`patch-check`（不编译，秒级）：

```
验证壳默认值补丁        verify-patch-003.mjs
验证内置扩展链路        verify-embed.mjs
检查皮肤选择器          check-css.mjs
检查 configurationDefaults  verify-defaults.mjs
检查字体分片            check-fonts.mjs
检查字形覆盖            check-font-coverage.mjs
检查主题颜色完整性      check-themes.mjs
检查默认主题名匹配      check-theme-defaults-match.mjs
检查构建闸门            check-gate.mjs
检查 workflow shell 安全性  check-workflow-shells.mjs
workflow shell 判据自检 check-workflow-shells-selftest.mjs
产物体检判据自检        verify-artifact-selftest.mjs
版本管理端到端          e2e-version.mjs（需 install）
```

`windows` job（会编译，30+ 分钟）：

```
构建（gulp）
取中文语言包            fetch-language-pack.mjs
内置中文语言包          embed-language-pack.mjs
壳默认值判据自检        verify-shell-defaults-selftest.mjs
检查壳默认值            verify-shell-defaults.mjs
首启动验收（真机）      verify-first-run.mjs
打包
产物体检                verify-artifact.mjs
```

---

## 六、文档维护规则

1. **完成后立刻写**，不要攒到"这一轮结束"——上下文压缩会吃掉细节
2. **写「为什么」而不是「做了什么」**：diff 能看出改了什么，看不出为什么
3. **STATUS.md 只写快照**，设计动机留在 PLAN-*，避免两份文档漂移
4. **新文档必须登记到本文件**，否则等于不存在
5. **过期的内容要么更新要么删**，不要留着"以防万一"——它会误导人
