/**
 * DashScope / 百炼凭据判定（纯逻辑，可单测）。
 *
 * 抽出来的原因：这一层的错误全是静默的。
 *   - workspaceId 缺省 "" → URL 变成 https://.cn-beijing.maas...，
 *     请求失败后很多路径会 catch 掉退回降级，作者永远不知道少了配置
 *   - 把整条 URL 贴进 workspaceId 字段（很常见）→ 同样拼出无效域名
 *
 * 所以判定要和「拿去拼 URL」的动作分开，判定本身能测。
 */

export interface RagCreds {
  /** 能建索引 / 检索（Embedding 只需要 key） */
  usable: boolean;
  /** 能做 Rerank（需要 key + workspaceId） */
  canRerank: boolean;
  /** 缺了哪些字段 */
  missing: ("apiKey" | "workspaceId")[];
  /** 裁掉空白后的实际值 */
  apiKey: string;
  workspaceId: string;
  /** 能看出是「填错了」的情况（不影响 usable，但要说） */
  warnings: string[];
}

const WS_RE = /^llm-[a-z0-9]+$/i;

export function ragCredentials(raw: { apiKey?: string; workspaceId?: string }): RagCreds {
  const apiKey = (raw.apiKey ?? "").trim();
  const workspaceId = (raw.workspaceId ?? "").trim();

  const missing: RagCreds["missing"] = [];
  if (!apiKey) missing.push("apiKey");
  if (!workspaceId) missing.push("workspaceId");

  const warnings: string[] = [];
  if (workspaceId) {
    if (/^https?:\/\//i.test(workspaceId)) {
      // 最常见的误填：把整条 base URL 贴进来了
      const guess = workspaceId.match(/(llm-[a-z0-9]+)/i)?.[1];
      warnings.push(
        guess
          ? `这里应该只填业务空间 ID，不要填整条地址。看起来是「${guess}」。`
          : "这里应该只填业务空间 ID（形如 llm-xxxxxxxx），不要填整条地址。",
      );
    } else if (!WS_RE.test(workspaceId)) {
      warnings.push(`业务空间 ID 通常形如 llm-xxxxxxxx，当前是「${workspaceId}」，请确认没贴错。`);
    }
  }

  return {
    usable: !!apiKey,
    canRerank: !!apiKey && !!workspaceId,
    missing,
    apiKey,
    workspaceId,
    warnings,
  };
}

export interface DecisionCreds {
  usable: boolean;
  missing: ("apiKey" | "workspaceId")[];
  apiKey: string;
  workspaceId: string;
  /** 缺什么时给作者的提示语 */
  hint: string;
}

export function decisionCredentials(raw: { apiKey?: string; workspaceId?: string }): DecisionCreds {
  const apiKey = (raw.apiKey ?? "").trim();
  const workspaceId = (raw.workspaceId ?? "").trim();

  const missing: DecisionCreds["missing"] = [];
  if (!apiKey) missing.push("apiKey");
  if (!workspaceId) missing.push("workspaceId");

  let hint = "";
  if (missing.length === 2) {
    hint = "决策模型需要两项设置：DashScope API Key 和业务空间 ID。";
  } else if (missing[0] === "apiKey") {
    hint = "决策模型缺少 DashScope API Key。";
  } else if (missing[0] === "workspaceId") {
    hint = "决策模型缺少业务空间 ID（形如 llm-xxxxxxxx，不是 Key）。";
  }

  return {
    usable: !!apiKey && !!workspaceId,
    missing,
    apiKey,
    workspaceId,
    hint,
  };
}

/**
 * 打日志 / 显示状态栏时的 key 掩码。
 * 前 4 后 4，中间固定星号——不要按长度出星号，那会泄露长度。
 */
export function maskKey(key: string): string {
  const k = (key ?? "").trim();
  if (!k) return "";
  if (k.length <= 10) return "***";
  return `${k.slice(0, 4)}****${k.slice(-4)}`;
}
