import { once } from "node:events";
import { createServer } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { LocalDecisionProvider } from "./local-provider.js";
import { q } from "./provider.js";
import { reviewText, reviewToDiagnostics } from "./scenes.js";

const config = {
  baseUrl: "http://127.0.0.1:8080/v1/",
  apiKey: "test-key",
  model: "Qwen3-Q4_K_M",
};
const request = {
  state: "证据未给出。",
  questions: { supported: q.noul("证据是否支持？") },
};

function completion(content: string, finishReason = "stop") {
  return {
    id: "local-1",
    model: config.model,
    choices: [{ finish_reason: finishReason, message: { content } }],
    usage: { prompt_tokens: 73 },
  };
}

function withAnswer(content: string, finishReason?: string) {
  return new LocalDecisionProvider({
    ...config,
    fetchImpl: async () => new Response(JSON.stringify(completion(content, finishReason))),
  });
}

describe("LocalDecisionProvider", () => {
  it("uses a loopback chat endpoint with a strict schema and returns all three answer types", async () => {
    const observed: { method?: string; url?: string; auth?: string; body?: { messages: { content: string }[] } } = {};
    const server = createServer(async (req, res) => {
      observed.method = req.method;
      observed.url = req.url;
      observed.auth = req.headers.authorization;
      req.setEncoding("utf8");
      let raw = "";
      for await (const chunk of req) raw += chunk;
      observed.body = JSON.parse(raw);
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Connection", "close");
      res.end(JSON.stringify(completion('{"q1":1,"q2":false,"q3":2}')));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test port");
      const decider = new LocalDecisionProvider({ ...config, baseUrl: `http://127.0.0.1:${address.port}` });
      const result = await decider.decide({
        state: { 正文: "她想起了母亲轻声说过的话。" },
        questions: {
          mood: q.choice({ calm: "日常", warmth: "温暖" }, "主导情绪"),
          conflict: q.noul("是否存在矛盾？"),
          tension: q.score(["平静", "不安", "戒备"]),
        },
      });

      expect(observed).toMatchObject({
        method: "POST",
        url: "/v1/chat/completions",
        auth: "Bearer test-key",
        body: {
          model: config.model,
          stream: false,
          temperature: 0,
          max_tokens: 60,
          reasoning_effort: "none",
          chat_template_kwargs: { enable_thinking: false },
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "novelpad_decision",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  q1: { enum: [0, 1, null] },
                  q2: { enum: [true, false, null] },
                  q3: { enum: [0, 1, 2, null] },
                },
                required: ["q1", "q2", "q3"],
                additionalProperties: false,
              },
            },
          },
        },
      });
      expect(JSON.parse(observed.body!.messages[1].content)).toMatchObject({
        state: { 正文: "她想起了母亲轻声说过的话。" },
        questions: {
          q1: {
            name: "mood",
            type: "choice",
            instructions: "主导情绪",
            criteria: [
              { index: 0, key: "calm", description: "日常" },
              { index: 1, key: "warmth", description: "温暖" },
            ],
          },
          q2: { name: "conflict", type: "noul" },
          q3: { name: "tension", type: "score", criteria: [
            { index: 0, description: "平静" },
            { index: 1, description: "不安" },
            { index: 2, description: "戒备" },
          ] },
        },
      });
      expect(result).toMatchObject({
        model: config.model,
        requestId: "local-1",
        answers: {
          mood: { type: "choice", choice: "warmth", confidence: 0.65, probabilities: {} },
          conflict: { type: "noul", noul: 0.35 },
          tension: { type: "score", score: 2, confidence: 0.65, legend: { "0": "平静", "1": "不安", "2": "戒备" }, probabilities: {} },
        },
        usage: { inputTokens: 73 },
      });
    } finally {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections?.();
      await closed;
    }
  });

  it("keeps local review warnings below error and handles unknown values", async () => {
    const decider = withAnswer('{"q1":false,"q2":true,"q3":null,"q4":null,"q5":1,"q6":null}');
    const verdict = await reviewText(decider, { text: "他想起了一件旧事。", characters: [] });
    expect(verdict.loreConflict.noul).toBe(0.5);
    expect(verdict.aiStyle).toMatchObject({ score: 0, confidence: 0 });
    expect(verdict.mood).toMatchObject({ choice: "other", confidence: 0 });
    expect(reviewToDiagnostics(verdict)).toEqual([
      expect.objectContaining({ severity: "warning", rule: "novelpad/decision-pov" }),
      expect.objectContaining({ severity: "warning", rule: "novelpad/decision-ooc" }),
    ]);
  });

  it("reports an unknown choice when the question has no safe fallback", async () => {
    const decider = withAnswer('{"q1":null}');
    await expect(decider.decide({
      state: "线索不足。",
      questions: { target: q.choice({ first: "第一项", second: "第二项" }) },
    })).rejects.toThrow("缺少回答");
  });

  it.each([
    ["invalid JSON", '<think>想法</think>{"q1":true}', "stop", "不是有效 JSON"],
    ["unknown question", '{"q9":true}', "stop", "不符合约定"],
    ["missing question", '{}', "stop", "数量不符合约定"],
    ["extra confidence", '{"q1":true,"confidence":1}', "stop", "数量不符合约定"],
    ["self-reported probability", '{"q1":0.99}', "stop", "不符合约定"],
    ["unfinished completion", '{"q1":true}', "length", "未完成决策回答"],
  ])("rejects %s", async (_case, content, finishReason, message) => {
    await expect(withAnswer(content, finishReason).decide(request)).rejects.toMatchObject({
      name: "DecisionError",
      message: expect.stringContaining(message),
    });
  });

  it("rejects choice or score indices outside their criteria", async () => {
    for (const questions of [
      { answer: q.choice({ other: "其他" }) },
      { answer: q.score(["轻微", "明显"]) },
    ]) {
      await expect(withAnswer('{"q1":2}').decide({ ...request, questions })).rejects.toThrow("不符合约定");
    }
  });

  it("preserves HTTP failures and invalid service response errors", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("model is loading", { status: 503 }))
      .mockResolvedValueOnce(new Response("not JSON"));
    const decider = new LocalDecisionProvider({ ...config, fetchImpl });
    await expect(decider.decide(request)).rejects.toMatchObject({
      name: "DecisionError",
      status: 503,
      body: "model is loading",
    });
    expect(fetchImpl).toHaveBeenCalledWith("http://127.0.0.1:8080/v1/chat/completions", expect.objectContaining({
      redirect: "error",
    }));
    await expect(decider.decide(request)).rejects.toThrow("响应不是有效 JSON");
  });

  it("supports cancellation and times out stalled requests", async () => {
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    }));
    const decider = new LocalDecisionProvider({ ...config, fetchImpl, timeoutMs: 20 });
    const caller = new AbortController();
    const running = decider.decide({ ...request, signal: caller.signal });
    caller.abort();
    await expect(running).rejects.toThrow("本地决策已取消");
    await expect(decider.decide({ ...request, signal: caller.signal })).rejects.toThrow("本地决策已取消");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await expect(decider.decide(request)).rejects.toThrow("本地决策超时");
  });

  it("rejects nonlocal endpoints and unsupported inputs before dispatch", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(() => new LocalDecisionProvider({ ...config, baseUrl: "https://example.com/v1", fetchImpl })).toThrow("本机");
    const decider = new LocalDecisionProvider({ ...config, fetchImpl });
    await expect(decider.decide({ ...request, image: { url: "https://example.com/file.jpg" } })).rejects.toThrow("仅支持文本");
    await expect(decider.decide({ ...request, questions: {} })).rejects.toThrow("1 到 16 个问题");
    await expect(decider.decide({ ...request, questions: { mood: q.choice({}) } })).rejects.toThrow("选项数量无效");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
