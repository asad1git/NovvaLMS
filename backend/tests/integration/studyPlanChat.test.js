const request = require("supertest");
const app = require("../../server");
const Material = require("../../models/Material");
const Quiz = require("../../models/Quiz");
const Question = require("../../models/Question");
const QuizAttempt = require("../../models/QuizAttempt");
const Answer = require("../../models/Answer");
const ChatSession = require("../../models/ChatSession");
const Message = require("../../models/Message");
const gemini = require("../../services/ai/geminiProvider");
const {
  connectTestDB,
  disconnectTestDB,
  makeUser,
  makeOpenTerm,
  makeCourse,
  makeOffering,
  enroll,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/**
 * AI study plan + flashcards (POST /api/courses/:id/study-plan) and the
 * chatbot's "New chat" (DELETE /api/courses/:id/chat/messages). Every AI key
 * is blank in tests, so the real "not configured" path is exercised; the
 * success-path tests spy on the Gemini provider's generateStudyPlan (the
 * chain is "gemini" in tests) so no network call is ever made.
 */
const RECURSION = "Recursion is when a function calls itself. Every recursive function needs a base case to stop.";
const HASHING = "Hashing maps keys to array positions using a hash function. Collisions are resolved by chaining.";

async function addMaterial(offering, teacher, title, text) {
  // Precomputed "embeddings" let buildCourseChunks skip file extraction; with
  // no AI key, the query embedding fails and retrieval degrades to keyword
  // overlap — the exact pre-embeddings behaviour.
  return Material.create({
    courseOffering: offering._id,
    uploadedBy: teacher.user._id,
    title,
    fileName: `${title}.txt`,
    fileUrl: `${title}-missing.txt`,
    fileType: "txt",
    fileSize: text.length,
    embeddings: [{ chunkIndex: 0, text, vector: [0.1, 0.2, 0.3] }],
  });
}

/** A submitted attempt where the student got every "Recursion" question wrong. */
async function makeWeakTopicAttempt(offering, teacher, student) {
  const quiz = await Quiz.create({
    courseOffering: offering._id,
    title: "Quiz 1",
    createdBy: teacher.user._id,
    durationMinutes: 10,
    isPublished: true,
  });
  const q = await Question.create({
    quiz: quiz._id,
    type: "mcq",
    text: "What stops recursion?",
    options: ["base case", "loop", "stack", "heap"],
    correctOptionIndex: 0,
    topic: "Recursion",
  });
  const attempt = await QuizAttempt.create({
    quiz: quiz._id,
    student: student.user._id,
    submittedAt: new Date(),
    score: 0,
    maxScore: 1,
    totalQuestions: 1,
    gradingComplete: true,
  });
  await Answer.create({ attempt: attempt._id, question: q._id, selectedOptionIndex: 2 });
}

describe("POST /api/courses/:id/study-plan", () => {
  let teacher, student, outsider, offering, emptyOffering;

  beforeAll(async () => {
    teacher = await makeUser("teacher");
    student = await makeUser("student", { name: "Zainab Secretname", email: "zainab.secret@test.local" });
    outsider = await makeUser("student");
    const term = await makeOpenTerm();
    offering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
    emptyOffering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
    await enroll(student.user, offering);
    await enroll(student.user, emptyOffering);
    await addMaterial(offering, teacher, "Week 2 Recursion", RECURSION);
    await addMaterial(offering, teacher, "Week 3 Hashing", HASHING);
  });

  afterEach(() => jest.restoreAllMocks());

  test("a student not enrolled in the offering gets 403", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`).set(outsider.auth);
    expect(res.status).toBe(403);
  });

  test("a teacher (even the owning one) gets 403 — student-only route", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`).set(teacher.auth);
    expect(res.status).toBe(403);
  });

  test("no token gets 401", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`);
    expect(res.status).toBe(401);
  });

  test("a course with no readable material is a 400, before any AI call", async () => {
    const spy = jest.spyOn(gemini, "generateStudyPlan");
    const res = await request(app).post(`/api/courses/${emptyOffering._id}/study-plan`).set(student.auth);
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  test("with no AI key configured, the endpoint fails cleanly with 502 'not configured'", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`).set(student.auth);
    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/not configured/);
  });

  test("no weak topics → revision mode; output is sanitized (real titles only, ≤5 cards)", async () => {
    const spy = jest.spyOn(gemini, "generateStudyPlan").mockResolvedValue({
      plan: [
        {
          topic: "Hashing",
          focusNote: "Revise how collisions are resolved.",
          revisionMaterials: ["week 3 hashing", "Made Up Lecture"],
          flashcards: [
            ...Array.from({ length: 7 }, (_, i) => ({ front: `Q${i}`, back: `A${i}` })),
            { front: "", back: "dropped" },
          ],
        },
      ],
    });

    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`).set(student.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.mode).toBe("revision");
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ topics: [] }));
    const [entry] = res.body.data.plan;
    expect(entry.revisionMaterials).toEqual(["Week 3 Hashing"]);
    expect(entry.flashcards).toHaveLength(5);
  });

  test("weak topics → retrieved context for those topics, and no student PII in the prompt", async () => {
    await makeWeakTopicAttempt(offering, teacher, student);
    const spy = jest.spyOn(gemini, "generateStudyPlan").mockResolvedValue({
      plan: [{ topic: "Recursion", focusNote: "Base cases.", revisionMaterials: ["Week 2 Recursion"], flashcards: [{ front: "f", back: "b" }] }],
    });

    const res = await request(app).post(`/api/courses/${offering._id}/study-plan`).set(student.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.mode).toBe("weak_topics");
    expect(res.body.data.weakTopics).toEqual([{ topic: "Recursion", percentage: 0 }]);

    const { context, topics } = spy.mock.calls[0][0];
    expect(topics).toEqual(["Recursion"]);
    expect(context).toContain("base case");
    expect(context).toContain("Week 2 Recursion");
    expect(context).not.toMatch(/Zainab|Secretname|zainab\.secret/i);
  });
});

describe("DELETE /api/courses/:id/chat/messages (New chat)", () => {
  let teacher, alice, bob, offering, aliceSession, bobSession;

  beforeAll(async () => {
    teacher = await makeUser("teacher");
    alice = await makeUser("student");
    bob = await makeUser("student");
    const term = await makeOpenTerm();
    offering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
    await enroll(alice.user, offering);
    await enroll(bob.user, offering);

    aliceSession = await ChatSession.create({ student: alice.user._id, courseOffering: offering._id });
    bobSession = await ChatSession.create({ student: bob.user._id, courseOffering: offering._id });
    await Message.create([
      { session: aliceSession._id, role: "user", content: "alice q" },
      { session: aliceSession._id, role: "assistant", content: "alice a" },
      { session: bobSession._id, role: "user", content: "bob q" },
    ]);
  });

  test("a teacher cannot clear a student's chat (403)", async () => {
    const res = await request(app).delete(`/api/courses/${offering._id}/chat/messages`).set(teacher.auth);
    expect(res.status).toBe(403);
    expect(await Message.countDocuments({ session: aliceSession._id })).toBe(2);
  });

  test("a student clears only their OWN messages; the session survives and others are untouched", async () => {
    const res = await request(app).delete(`/api/courses/${offering._id}/chat/messages`).set(alice.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.deletedCount).toBe(2);
    expect(await Message.countDocuments({ session: aliceSession._id })).toBe(0);
    expect(await Message.countDocuments({ session: bobSession._id })).toBe(1);
    expect(await ChatSession.exists({ _id: aliceSession._id })).toBeTruthy();

    const after = await request(app).get(`/api/courses/${offering._id}/chat/messages`).set(alice.auth);
    expect(after.body.data).toEqual([]);
  });

  test("a non-enrolled student gets 403", async () => {
    const outsider = await makeUser("student");
    const res = await request(app).delete(`/api/courses/${offering._id}/chat/messages`).set(outsider.auth);
    expect(res.status).toBe(403);
    expect(await Message.countDocuments({ session: bobSession._id })).toBe(1);
  });
});
