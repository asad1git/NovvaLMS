/**
 * Shared OpenAI-compatible SSE parsing (services/ai/openaiCompatStream.js),
 * used by the Groq/OpenAI/NVIDIA chatStream + parentChatStream methods.
 * Fake response bodies only — no network.
 */
const { parseOpenAISse } = require("../../services/ai/openaiCompatStream");

/** A Web ReadableStream that emits the given string pieces as separate reads. */
function fakeBody(pieces) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const p of pieces) controller.enqueue(enc.encode(p));
      controller.close();
    },
  });
}

const frame = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const delta = (content, extra = {}) => frame({ choices: [{ delta: { content, ...extra } }] });

async function collect(gen) {
  const out = [];
  for await (const d of gen) out.push(d);
  return out;
}

describe("parseOpenAISse", () => {
  test("yields content deltas in order and stops at [DONE]", async () => {
    const body = fakeBody([delta("Hel"), delta("lo"), "data: [DONE]\n\n", delta("never")]);
    expect(await collect(parseOpenAISse(body))).toEqual(["Hel", "lo"]);
  });

  test("reassembles a frame split across network reads", async () => {
    const whole = delta("split across reads");
    const body = fakeBody([whole.slice(0, 15), whole.slice(15, 30), whole.slice(30), "data: [DONE]\n"]);
    expect((await collect(parseOpenAISse(body))).join("")).toBe("split across reads");
  });

  test("never yields reasoning fields, role-only frames, comments or malformed frames", async () => {
    const body = fakeBody([
      ": keep-alive comment\n\n",
      frame({ choices: [{ delta: { role: "assistant" } }] }),
      frame({ choices: [{ delta: { reasoning: "secret thoughts", reasoning_content: "more" } }] }),
      "data: {not json\n\n",
      delta("answer", { reasoning: "hidden" }),
      frame({ choices: [{ delta: {}, finish_reason: "stop" }] }),
      "data: [DONE]\n\n",
    ]);
    expect(await collect(parseOpenAISse(body))).toEqual(["answer"]);
  });

  test("handles CRLF line endings and a final line with no trailing newline", async () => {
    const body = fakeBody([delta("a").replace(/\n/g, "\r\n"), `data: ${JSON.stringify({ choices: [{ delta: { content: "b" } }] })}`]);
    expect(await collect(parseOpenAISse(body))).toEqual(["a", "b"]);
  });

  test("an in-stream error frame throws", async () => {
    const body = fakeBody([delta("partial"), frame({ error: { message: "overloaded" } })]);
    const gen = parseOpenAISse(body);
    await expect(collect(gen)).rejects.toThrow(/overloaded/);
  });
});

describe("Groq chatStream over the shared helper", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.GROQ_API_KEY;
  });

  test("sends stream:true with reasoning_effort low and yields only content", async () => {
    process.env.GROQ_API_KEY = "test-key";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: fakeBody([delta("", { reasoning: "think" }), delta("Grounded "), delta("answer"), "data: [DONE]\n\n"]),
    });
    const groq = require("../../services/ai/groqProvider");
    const out = await collect(groq.chatStream({ context: "CTX", question: "q?", history: [] }));
    expect(out.join("")).toBe("Grounded answer");

    const sent = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(sent.stream).toBe(true);
    expect(sent.reasoning_effort).toBe("low");
    expect(sent.messages[0].role).toBe("system");
  });

  test("a non-2xx response throws before any delta (so failover can still happen)", async () => {
    process.env.GROQ_API_KEY = "test-key";
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, text: async () => "bad key" });
    const groq = require("../../services/ai/groqProvider");
    await expect(collect(groq.parentChatStream({ context: "", question: "q", history: [] }))).rejects.toThrow(
      /Groq API error \(401\)/
    );
  });
});

describe("study plan prompt is byte-identical across all four providers", () => {
  test("same text for the weak-topic and revision variants", () => {
    const providers = ["gemini", "openai", "nvidia", "groq"].map((n) => require(`../../services/ai/${n}Provider`));
    for (const topics of [["Recursion", "Hashing"], []]) {
      const prompts = providers.map((p) => p.buildStudyPlanPrompt("CTX", topics));
      expect(new Set(prompts).size).toBe(1);
    }
    for (const p of providers) {
      expect(typeof p.generateStudyPlan).toBe("function");
      expect(typeof p.chatStream).toBe("function");
      expect(typeof p.parentChatStream).toBe("function");
    }
  });
});
