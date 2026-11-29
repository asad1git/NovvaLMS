/**
 * External AI Service Layer — ordered provider failover (services/ai/index.js).
 * Providers are mocked, so these tests make no network calls.
 */
jest.mock("../../services/ai/geminiProvider", () => ({
  generateQuiz: jest.fn(),
  gradeSubjective: jest.fn(),
  chatStream: jest.fn(),
}));
jest.mock("../../services/ai/nvidiaProvider", () => ({
  generateQuiz: jest.fn(),
  gradeSubjective: jest.fn(),
  chat: jest.fn(),
}));

const gemini = require("../../services/ai/geminiProvider");
const nvidia = require("../../services/ai/nvidiaProvider");
const { getAIProvider } = require("../../services/ai");

async function collect(gen) {
  const out = [];
  for await (const d of gen) out.push(d);
  return out;
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env.AI_PROVIDER_CHAIN = "gemini,nvidia";
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  console.warn.mockRestore();
  process.env.AI_PROVIDER_CHAIN = "gemini";
});

describe("AI provider failover chain", () => {
  test("uses the primary provider when it succeeds (fallback never called)", async () => {
    gemini.generateQuiz.mockResolvedValue({ questions: ["q1"] });
    const res = await getAIProvider().generateQuiz({ text: "x", numQuestions: 1 });
    expect(res).toEqual({ questions: ["q1"] });
    expect(nvidia.generateQuiz).not.toHaveBeenCalled();
  });

  test("falls over to the next provider when the primary fails", async () => {
    gemini.gradeSubjective.mockRejectedValue(new Error("429 rate limited"));
    nvidia.gradeSubjective.mockResolvedValue({ score: 3, justification: "ok" });
    const res = await getAIProvider().gradeSubjective({ question: "q", maxScore: 5, answer: "a" });
    expect(res.score).toBe(3);
  });

  test("surfaces the last error when every provider fails", async () => {
    gemini.generateQuiz.mockRejectedValue(new Error("gemini down"));
    nvidia.generateQuiz.mockRejectedValue(new Error("nvidia down"));
    await expect(getAIProvider().generateQuiz({})).rejects.toThrow("nvidia down");
  });

  test("streaming: fails over BEFORE the first token is sent", async () => {
    gemini.chatStream.mockImplementation(async function* () {
      throw new Error("bad key");
    });
    nvidia.chat.mockResolvedValue({ answer: "from fallback" });
    expect(await collect(getAIProvider().chatStream({}))).toEqual(["from fallback"]);
  });

  test("streaming: never switches provider AFTER partial output (no corrupted answer)", async () => {
    gemini.chatStream.mockImplementation(async function* () {
      yield "partial ";
      throw new Error("connection dropped");
    });
    nvidia.chat.mockResolvedValue({ answer: "should never appear" });
    await expect(collect(getAIProvider().chatStream({}))).rejects.toThrow("connection dropped");
    expect(nvidia.chat).not.toHaveBeenCalled();
  });

  test("an unknown provider name is a configuration error", async () => {
    process.env.AI_PROVIDER_CHAIN = "gemini,madeup";
    await expect(getAIProvider().generateQuiz({})).rejects.toThrow(/Unknown AI provider/);
  });
});
