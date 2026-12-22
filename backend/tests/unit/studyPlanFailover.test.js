/**
 * generateStudyPlan is wired through the same ordered failover chain as every
 * other AI method (services/ai/index.js). Providers are mocked — no network.
 */
jest.mock("../../services/ai/groqProvider", () => ({ generateStudyPlan: jest.fn() }));
jest.mock("../../services/ai/geminiProvider", () => ({ generateStudyPlan: jest.fn() }));

const groq = require("../../services/ai/groqProvider");
const gemini = require("../../services/ai/geminiProvider");
const { getAIProvider } = require("../../services/ai");

const ARGS = { context: "LECTURE EXCERPTS:\nx", topics: ["Recursion"] };

beforeEach(() => {
  jest.resetAllMocks();
  process.env.AI_PROVIDER_CHAIN = "groq,gemini";
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  console.warn.mockRestore();
  process.env.AI_PROVIDER_CHAIN = "gemini";
});

describe("generateStudyPlan failover", () => {
  test("served by the primary provider, with the args passed through unchanged", async () => {
    groq.generateStudyPlan.mockResolvedValue({ plan: [{ topic: "Recursion" }] });
    const res = await getAIProvider().generateStudyPlan(ARGS);
    expect(res.plan[0].topic).toBe("Recursion");
    expect(groq.generateStudyPlan).toHaveBeenCalledWith(ARGS);
    expect(gemini.generateStudyPlan).not.toHaveBeenCalled();
  });

  test("falls over to the next provider when the primary fails", async () => {
    groq.generateStudyPlan.mockRejectedValue(new Error("429 rate limited"));
    gemini.generateStudyPlan.mockResolvedValue({ plan: [{ topic: "From fallback" }] });
    const res = await getAIProvider().generateStudyPlan(ARGS);
    expect(res.plan[0].topic).toBe("From fallback");
  });

  test("surfaces the last error when every provider fails", async () => {
    groq.generateStudyPlan.mockRejectedValue(new Error("groq down"));
    gemini.generateStudyPlan.mockRejectedValue(new Error("gemini down"));
    await expect(getAIProvider().generateStudyPlan(ARGS)).rejects.toThrow("gemini down");
  });
});
