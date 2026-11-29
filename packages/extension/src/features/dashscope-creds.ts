/**
 * DashScope 凭据的读取与存储。
 *
 * 为什么先查 SecretStorage 再退回 settings：
 *   - 新用户走 SecretStorage（不进 settings.json、不会被 Settings Sync
 *     带到别的机器，也不会被任何能读工作区配置的工具看到）
 *   - 老用户可能已经把 key 填在 `novelpad.rag.apiKey` 里，**不能让他们
 *     升级后突然不能用了**。所以读的时候两边都看，写的时候只写 SecretStorage
 *
 * 这条双读策略本身值得测（creds-rules 那边测纯判定，这边测优先级）。
 */
import * as vscode from "vscode";
import { ragCredentials, decisionCredentials, maskKey } from "../features/creds-rules";

/** SecretStorage 里存百炼 key 的键；与 Copilot 的 key 分开（不同服务商） */
export const DASHSCOPE_SECRET = "novelpad.dashscope.apiKey";

export interface DashScopeEnv {
  apiKey: string;
  workspaceId: string;
  /** key 来自哪里，用于提示与迁移 */
  source: "secret" | "settings" | "none";
}

/**
 * 读百炼凭据。
 *
 * workspaceId 只有 settings 一个来源（它不是秘密）。
 * apiKey 优先 SecretStorage。
 */
export async function readDashScopeEnv(secrets: vscode.SecretStorage): Promise<DashScopeEnv> {
  const c = vscode.workspace.getConfiguration();
  const workspaceId = c.get<string>("novelpad.rag.workspaceId", "").trim();

  const fromSecret = (await secrets.get(DASHSCOPE_SECRET))?.trim() ?? "";
  if (fromSecret) {
    return { apiKey: fromSecret, workspaceId, source: "secret" };
  }

  // 兼容：老用户可能填在 settings 里
  const fromSettings = c.get<string>("novelpad.rag.apiKey", "").trim();
  if (fromSettings) {
    return { apiKey: fromSettings, workspaceId, source: "settings" };
  }

  return { apiKey: "", workspaceId, source: "none" };
}

/** RAG 视角的判定（能不能建索引 / 能不能 rerank） */
export function ragEnvReady(env: DashScopeEnv) {
  return ragCredentials({ apiKey: env.apiKey, workspaceId: env.workspaceId });
}

/** 决策模型视角的判定（两项都必需） */
export function decisionEnvReady(env: DashScopeEnv) {
  return decisionCredentials({ apiKey: env.apiKey, workspaceId: env.workspaceId });
}

/**
 * 让作者输入并保存百炼 key（存进 SecretStorage）。
 * 与 Copilot 的 promptApiKey 保持一致的交互。
 */
export async function promptDashScopeKey(secrets: vscode.SecretStorage): Promise<void> {
  const key = await vscode.window.showInputBox({
    prompt: "输入百炼（DashScope）API Key，仅保存在本机，不会写进 settings.json",
    password: true,
    placeHolder: "sk-…",
    ignoreFocusOut: true,
  });
  if (key === undefined) return;
  const k = key.trim();
  if (!k) {
    await secrets.delete(DASHSCOPE_SECRET);
    void vscode.window.showInformationMessage("NovelPad：百炼 API Key 已清除");
    return;
  }
  await secrets.store(DASHSCOPE_SECRET, k);
  void vscode.window.showInformationMessage(`NovelPad：百炼 API Key 已保存（${maskKey(k)}）`);
}

/**
 * 把 settings 里已经填的 key 迁到 SecretStorage，然后把它从 settings 清掉。
 * 只在用户显式点「迁移」时调用——静默删用户设置不合适。
 */
export async function migrateKeyToSecret(secrets: vscode.SecretStorage): Promise<boolean> {
  const c = vscode.workspace.getConfiguration();
  const legacy = c.get<string>("novelpad.rag.apiKey", "").trim();
  if (!legacy) return false;

  await secrets.store(DASHSCOPE_SECRET, legacy);
  try {
    await c.update("novelpad.rag.apiKey", "", vscode.ConfigurationTarget.Global);
  } catch {
    // 工作区级设置可能需要 workspace 权限；至少 SecretStorage 已经写进去了
  }
  void vscode.window.showInformationMessage(`NovelPad：已把百炼 Key 移到安全存储（${maskKey(legacy)}），settings.json 里已清空`);
  return true;
}
