const request = require("supertest");
const app = require("../../server");
const Material = require("../../models/Material");
const ragEngine = require("../../services/ragEngine");
const path = require("path");
const { connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, settle } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/**
 * Sprint 4 integration: Material upload ⇄ RAG text extraction ⇄ chunking ⇄
 * retrieval (first half of US-05). No AI key is set in tests, so this also
 * checks that retrieval falls back to keyword matching instead of failing.
 */
const LECTURE =
  "Recursion is a technique where a function calls itself to solve a smaller version of the same problem. " +
  "Every recursive function needs a base case that stops the calls. " +
  "A stack is a last in first out structure used to store function calls. " +
  "Hashing maps keys to array positions using a hash function.";

describe("Upload → extraction → chunking → retrieval (US-05 part 1)", () => {
  let teacher, offering, materialId;

  beforeAll(async () => {
    teacher = await makeUser("teacher");
    const term = await makeOpenTerm();
    offering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
  });

  afterAll(async () => {
    if (materialId) await request(app).delete(`/api/materials/${materialId}`).set(teacher.auth);
  });

  test("an uploaded text lecture is extracted with no warning", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/materials`).set(teacher.auth)
      .field("title", "Lecture 3").attach("file", Buffer.from(LECTURE), "lecture3.txt");
    expect(res.status).toBe(201);
    expect(res.body.data.textExtractionWarning).toBeNull();
    materialId = res.body.data._id;
    await settle();
  });

  test("a file with no readable text is flagged at upload time", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/materials`).set(teacher.auth)
      .field("title", "Empty").attach("file", Buffer.from("%PDF-1.4\n%%EOF\n"), "empty.pdf");
    expect(res.status).toBe(201);
    expect(res.body.data.textExtractionWarning).toMatch(/AI features won't be able to use it/);
    await request(app).delete(`/api/materials/${res.body.data._id}`).set(teacher.auth);
  });

  test("the stored file is extracted, chunked and the related chunk is retrieved for a question", async () => {
    const m = await Material.findById(materialId);
    const filePath = path.join(__dirname, "../../uploads/materials", m.fileUrl);
    const text = await ragEngine.extractText(filePath, m.fileType);
    const chunks = ragEngine.chunkText(text).map((t, i) => ({ text: t, materialId: m._id, chunkIndex: i }));
    expect(chunks.length).toBeGreaterThan(0);

    const found = await ragEngine.selectRelevantChunksSemantic(chunks, "why does recursion need a base case", 5);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].text).toMatch(/base case/);
  });

  test("an unrelated question retrieves nothing, so no AI call would be made", async () => {
    const m = await Material.findById(materialId);
    const filePath = path.join(__dirname, "../../uploads/materials", m.fileUrl);
    const chunks = ragEngine.chunkText(await ragEngine.extractText(filePath, m.fileType)).map((t) => ({ text: t }));
    const found = await ragEngine.selectRelevantChunksSemantic(chunks, "capital of France", 5);
    expect(found).toEqual([]);
  });
});
