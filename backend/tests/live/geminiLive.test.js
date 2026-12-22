/**
 * Live AI integration tests: these call the real Google Gemini API.
 *
 * Not part of `npm test` (ignored in the Jest config) because they need a
 * real key, use free-tier quota and take ~10-30 s per call. Run on demand:
 *
 *   LIVE_GEMINI_API_KEY=<key> npm run test:live
 *   LIVE_GEMINI_API_KEY=<key> LIVE_NVIDIA_API_KEY=<key> LIVE_AI_CHAIN=nvidia npm run test:live
 *
 * The key is read from the environment only and is never written to disk.
 */
const LIVE_KEY = process.env.LIVE_GEMINI_API_KEY;
process.env.GEMINI_API_KEY = LIVE_KEY || "";
process.env.NVIDIA_API_KEY = process.env.LIVE_NVIDIA_API_KEY || "";
// Which provider(s) answer the generation tests. Default: Gemini only.
// LIVE_AI_CHAIN=nvidia (or gemini,nvidia) tests the other providers.
// Embeddings always come from Gemini (see services/ai/embeddings.js).
process.env.AI_PROVIDER_CHAIN = process.env.LIVE_AI_CHAIN || "gemini";

const { getAIProvider } = require("../../services/ai");
const { embedTexts, cosineSimilarity } = require("../../services/ai/embeddings");
const rag = require("../../services/ragEngine");

const REFUSAL = "I do not have enough context from the uploaded material.";

const LECTURES = {
  recursion:
    "Recursion is a technique where a function calls itself to solve a smaller version of the same problem. " +
    "Every recursive function needs a base case that stops the calls, otherwise the program keeps calling itself " +
    "until it runs out of stack memory and crashes with a stack overflow. Factorial and Fibonacci are classic examples.",
  stacks:
    "A stack is a linear data structure that follows the Last In First Out rule. Push adds an element to the top " +
    "and pop removes the element from the top. Stacks are used for undo features and for checking balanced brackets.",
  hashing:
    "A hash table stores key value pairs. A hash function converts a key into an index in an array. When two keys " +
    "map to the same index this is called a collision, which can be handled by chaining or open addressing.",
};

const run = LIVE_KEY ? describe : describe.skip;
jest.setTimeout(120000);

run("Live Gemini integration (real API calls)", () => {
  const ai = getAIProvider();
  let pool; // chunks with real embedding vectors

  beforeAll(async () => {
    pool = [];
    for (const [title, text] of Object.entries(LECTURES)) {
      const emb = await rag.computeChunkEmbeddings(text);
      emb.forEach((e) => pool.push({ text: e.text, vector: e.vector, materialTitle: title }));
    }
  });

  test("LIVE-01 embeddings: Gemini returns real vectors and similar text scores higher", async () => {
    const [q, near, far] = await embedTexts([
      "why does a function that invokes itself need a stopping condition",
      LECTURES.recursion,
      LECTURES.hashing,
    ]);
    expect(q.length).toBeGreaterThan(100);
    const sNear = cosineSimilarity(q, near);
    const sFar = cosineSimilarity(q, far);
    console.log(`[LIVE-01] vector size=${q.length} cos(recursion)=${sNear.toFixed(3)} cos(hashing)=${sFar.toFixed(3)}`);
    expect(sNear).toBeGreaterThan(sFar);
  });

  test("LIVE-02 RAG retrieval: a paraphrased question selects the right lecture chunk first", async () => {
    expect(pool.every((c) => Array.isArray(c.vector))).toBe(true);
    const top = await rag.selectRelevantChunksSemantic(pool, "what happens if a self-calling routine never stops?", 5);
    console.log(`[LIVE-02] ranking: ${top.map((c) => `${c.materialTitle}(${c.score?.toFixed(3)})`).join(", ")}`);
    expect(top[0].materialTitle).toBe("recursion");
  });

  test("LIVE-03 chatbot answers an in-context question from the lecture text", async () => {
    const question = "Why does a recursive function need a base case?";
    const chunks = await rag.selectRelevantChunksSemantic(pool, question, 5);
    const context = "LECTURE EXCERPTS:\n" + chunks.map((c) => c.text).join("\n---\n");
    const { answer } = await ai.chat({ context, question, history: [] });
    console.log(`[LIVE-03] answer: ${answer.slice(0, 300)}`);
    expect(answer).not.toContain(REFUSAL);
    expect(answer.toLowerCase()).toMatch(/stack|stop|base case/);
  });

  test("LIVE-04 chatbot refuses a question the uploaded material does not cover", async () => {
    const context = "LECTURE EXCERPTS:\n" + LECTURES.stacks;
    const { answer } = await ai.chat({ context, question: "What is the capital of France?", history: [] });
    console.log(`[LIVE-04] answer: ${answer}`);
    expect(answer).toContain(REFUSAL);
  });

  test("LIVE-05 quiz generation returns valid, answer-keyed MCQs from lecture text", async () => {
    const res = await ai.generateQuiz({ text: LECTURES.recursion, numQuestions: 3 });
    const qs = res.questions || res;
    console.log(`[LIVE-05] ${qs.length} questions: ${qs.map((q) => q.text).join(" | ")}`);
    expect(qs.length).toBeGreaterThanOrEqual(1);
    for (const q of qs.filter((x) => (x.type || "mcq") === "mcq")) {
      expect(q.options).toHaveLength(4);
      expect(q.correctOptionIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctOptionIndex).toBeLessThan(4);
    }
  });

  test("LIVE-06 AI grading drafts a score within range with a justification", async () => {
    const r = await ai.gradeSubjective({
      question: "Explain why a recursive function needs a base case.",
      maxScore: 5,
      answer: "Without a base case the function keeps calling itself until the stack overflows.",
    });
    console.log(`[LIVE-06] score=${r.score}/5 justification: ${r.justification}`);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(5);
    expect(r.justification.length).toBeGreaterThan(10);
  });
});
