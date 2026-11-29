/**
 * DashScope 凭据判定单测。
 *
 * 为什么值得单独测：这三条规则错了都不抛异常，只是「静默降级」或
 * 「报一个看不懂的 HTTP 错」。作者会以为自己软件坏了。
 *
 * 规则来源（原先是 §3.4.1 的三个缺口）：
 *   1. workspaceId 缺省 "" → 拼出 https://.cn-beijing.maas... 无效 URL
 *   2. Provider 缓存不失效 → 改设置要重载窗口
 *   3. rag.apiKey 明文存 settings（这条是设计取舍，不在本文件测）
 */
import { describe, expect, it } from "vitest";
import { ragCredentials, decisionCredentials, maskKey } from "./creds-rules.js";

describe("ragCredentials", () => {
  it("只有 key：可以用 Embedding，但不能 Rerank", () => {
    const c = ragCredentials({ apiKey: "sk-abc", workspaceId: "" });
    expect(c.usable).toBe(true);
    expect(c.canRerank).toBe(false);
    expect(c.missing).toEqual(["workspaceId"]);
  });

  it("key + workspace：全功能可用", () => {
    const c = ragCredentials({ apiKey: "sk-abc", workspaceId: "llm-t6m8ulzq9jo8zss2" });
    expect(c.usable).toBe(true);
    expect(c.canRerank).toBe(true);
    expect(c.missing).toEqual([]);
  });

  it("只有 workspace 没有 key：完全不可用（key 是硬前提）", () => {
    const c = ragCredentials({ apiKey: "", workspaceId: "llm-x" });
    expect(c.usable).toBe(false);
    expect(c.canRerank).toBe(false);
    expect(c.missing).toEqual(["apiKey"]);
  });

  it("两者都缺：usable=false 且 missing 有两个", () => {
    const c = ragCredentials({ apiKey: "", workspaceId: "" });
    expect(c.usable).toBe(false);
    expect(c.missing).toEqual(["apiKey", "workspaceId"]);
  });

  it("空白字符不算填了（设置里误敲一个空格是常见事）", () => {
    expect(ragCredentials({ apiKey: "  ", workspaceId: "  " }).usable).toBe(false);
    expect(ragCredentials({ apiKey: "sk-abc", workspaceId: "  " }).canRerank).toBe(false);
  });

  it("workspaceId 两端空格会被裁掉（从控制台复制常带换行）", () => {
    const c = ragCredentials({ apiKey: "sk-abc", workspaceId: "  llm-t6m8ulzq9jo8zss2\n" });
    expect(c.workspaceId).toBe("llm-t6m8ulzq9jo8zss2");
    expect(c.canRerank).toBe(true);
  });

  it("workspaceId 形如 URL 时给出警告（用户容易把地址贴进来）", () => {
    const c = ragCredentials({
      apiKey: "sk-abc",
      workspaceId: "https://llm-t6m8ulzq9jo8zss2.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
    });
    expect(c.warnings.length).toBeGreaterThan(0);
    expect(c.warnings[0]).toContain("llm-");
  });
});

describe("decisionCredentials", () => {
  it("两项都必需（决策模型没有降级模式）", () => {
    expect(decisionCredentials({ apiKey: "sk-a", workspaceId: "" }).usable).toBe(false);
    expect(decisionCredentials({ apiKey: "", workspaceId: "llm-x" }).usable).toBe(false);
    expect(decisionCredentials({ apiKey: "sk-a", workspaceId: "llm-x" }).usable).toBe(true);
  });

  it("缺失项说清楚，不要笼统说「需要 API Key」", () => {
    expect(decisionCredentials({ apiKey: "", workspaceId: "" }).missing).toEqual(["apiKey", "workspaceId"]);
    expect(decisionCredentials({ apiKey: "sk-a", workspaceId: "" }).hint).toContain("业务空间");
  });
});

describe("maskKey", () => {
  it("不泄露完整 key，保留头尾便于核对", () => {
    const m = maskKey("sk-1234567890abcdef");
    expect(m).not.toContain("567890abc");
    expect(m.startsWith("sk-1")).toBe(true);
    expect(m.endsWith("cdef")).toBe(true);
  });
  it("短 key 直接全遮", () => {
    expect(maskKey("abc")).toBe("***");
    expect(maskKey("")).toBe("");
  });
});
