const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  chunkText,
  selectRelevantChunks,
  selectRelevantChunksSemantic,
  findMentionedMaterials,
  extractText,
} = require("../../services/ragEngine");
const { cosineSimilarity } = require("../../services/ai/embeddings");

describe("ragEngine.chunkText (RAG step 2)", () => {
  test("empty text yields no chunks", () => {
    expect(chunkText("   ")).toEqual([]);
  });

  test("short text yields exactly one chunk", () => {
    expect(chunkText("one two three")).toEqual(["one two three"]);
  });

  test("long text is split into overlapping ~500-word chunks", () => {
    const words = Array.from({ length: 1200 }, (_, i) => `w${i}`);
    const chunks = chunkText(words.join(" "), 500, 50);
    expect(chunks.length).toBe(3);
    expect(chunks[0].split(" ")).toHaveLength(500);
    // 50-word overlap: chunk 2 starts at word 450
    expect(chunks[1].split(" ")[0]).toBe("w450");
    // last word is never lost
    expect(chunks[chunks.length - 1].endsWith("w1199")).toBe(true);
  });
});

describe("ragEngine.selectRelevantChunks (keyword retrieval, RAG step 3)", () => {
  const pool = [
    { text: "Recursion is when a function calls itself with a base case", materialId: "m1" },
    { text: "A stack is a LIFO data structure with push and pop", materialId: "m2" },
    { text: "Hashing maps keys to buckets using a hash function", materialId: "m3" },
  ];

  test("ranks the chunk with the most query-term overlap first", () => {
    const res = selectRelevantChunks(pool, "what is a base case in recursion?");
    expect(res[0].materialId).toBe("m1");
  });

  test("drops zero-score chunks so off-topic questions get no context", () => {
    expect(selectRelevantChunks(pool, "capital of France")).toEqual([]);
  });

  test("a stopword-only query yields nothing", () => {
    expect(selectRelevantChunks(pool, "what is the")).toEqual([]);
  });

  test("respects topK", () => {
    expect(selectRelevantChunks(pool, "function stack hash", 2)).toHaveLength(2);
  });
});

describe("ragEngine.selectRelevantChunksSemantic (graceful degradation)", () => {
  test("with no stored vectors it falls back to keyword retrieval (no AI call)", async () => {
    const pool = [{ text: "binary search halves the interval", materialId: "m1" }];
    const res = await selectRelevantChunksSemantic(pool, "how does binary search work");
    expect(res).toHaveLength(1);
  });

  test("if embedding the query fails (no API key) it falls back instead of throwing", async () => {
    const pool = [
      { text: "binary search halves the interval", materialId: "m1", vector: [1, 0] },
      { text: "quick sort partitions around a pivot", materialId: "m2", vector: [0, 1] },
    ];
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const res = await selectRelevantChunksSemantic(pool, "binary search");
    warn.mockRestore();
    expect(res.map((c) => c.materialId)).toEqual(["m1"]);
  });
});

describe("ragEngine.findMentionedMaterials (title-based material lookup)", () => {
  const materials = [
    { _id: "a", title: "Week 1 Slides" },
    { _id: "b", title: "Recursion Notes" },
  ];

  test("matches a material named in the question, tolerating plural/singular", () => {
    expect(findMentionedMaterials("summarize week 1 slide", materials).map((m) => m._id)).toEqual(["a"]);
  });

  test("does not match unrelated questions", () => {
    expect(findMentionedMaterials("what is a hash table", materials)).toEqual([]);
  });
});

describe("ragEngine.extractText (RAG step 1)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novva-rag-"));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test("reads plain-text materials verbatim", async () => {
    const f = path.join(tmp, "a.txt");
    fs.writeFileSync(f, "Lecture 1: Big-O notation");
    expect((await extractText(f, "txt")).trim()).toBe("Lecture 1: Big-O notation");
  });

  test("rejects formats with no text layer (images/zip) with a clear error", async () => {
    const f = path.join(tmp, "a.png");
    fs.writeFileSync(f, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await expect(extractText(f, "png")).rejects.toThrow();
  });
});

describe("embeddings.cosineSimilarity", () => {
  test("identical vectors score 1, orthogonal score 0, opposite score -1", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });

  test("a zero vector scores 0 instead of NaN", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});
