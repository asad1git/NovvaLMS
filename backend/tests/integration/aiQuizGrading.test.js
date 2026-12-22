/**
 * Sprint 5-6 integration: Material ⇄ RAG extraction ⇄ AI quiz generation ⇄
 * quiz builder/publish (US-05 part 2), and quiz submission ⇄ AI draft grade ⇄
 * Teacher approval (US-06, HITL).
 *
 * The AI service is replaced by a fake provider so the tests are repeatable
 * and need no API key; the fake records every prompt it receives so we can
 * also check that no personal data is ever sent to it.
 */
const mockCalls = [];
const mockProvider = {
  generateQuiz: jest.fn(async ({ text, numQuestions }) => {
    mockCalls.push(text);
    return {
      questions: [
        { type: "mcq", text: "What stops a recursive function?", options: ["Base case", "Loop", "Stack", "Heap"], correctOptionIndex: 0, topic: "Recursion", explanation: "The base case ends the mockCalls." },
        { type: "mcq", text: "Broken question with three options", options: ["a", "b", "c"], correctOptionIndex: 0 },
        { type: "subjective", text: "Explain recursion in your own words.", modelAnswer: "A function that mockCalls itself on a smaller problem until a base case.", topic: "Recursion" },
      ].slice(0, numQuestions + 1),
    };
  }),
  gradeSubjective: jest.fn(async ({ answer }) => {
    mockCalls.push(answer);
    return { score: 4, justification: "Explains self-mockCalls and mentions the base case." };
  }),
};
jest.mock("../../services/ai", () => ({ getAIProvider: () => mockProvider }));

const request = require("supertest");
const app = require("../../server");
const Answer = require("../../models/Answer");
const QuizAttempt = require("../../models/QuizAttempt");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll, settle,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(async () => {
  await settle();
  await disconnectTestDB();
});

const LECTURE =
  "Recursion is a technique where a function mockCalls itself to solve a smaller version of the same problem. " +
  "Every recursive function needs a base case that stops the mockCalls, otherwise the program runs out of stack memory. " +
  "Examples include factorial, Fibonacci numbers and tree traversal.";

describe("AI quiz generation and teacher-approved AI grading (US-05, US-06)", () => {
  let teacher, otherTeacher, student, offering, materialId, quizId, subjId, attemptId;

  beforeAll(async () => {
    [teacher, otherTeacher] = await Promise.all([makeUser("teacher"), makeUser("teacher")]);
    student = await makeUser("student", { name: "Ali Raza Test", email: "ali.raza@test.local" });
    const term = await makeOpenTerm();
    offering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
    await enroll(student.user, offering);
    const up = await request(app).post(`/api/courses/${offering._id}/materials`).set(teacher.auth)
      .field("title", "Recursion notes").attach("file", Buffer.from(LECTURE), "recursion.txt");
    materialId = up.body.data._id;
  });

  afterAll(async () => {
    await request(app).delete(`/api/materials/${materialId}`).set(teacher.auth);
  });

  // ---------------- Sprint 5: AI quiz generation
  test("the course's Teacher generates questions from a lecture; invalid AI output is filtered out", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/quizzes/generate`).set(teacher.auth)
      .send({ materialId, numQuestions: 2, includeSubjective: true });
    expect(res.status).toBe(200);
    const qs = res.body.data.questions;
    expect(qs).toHaveLength(2); // the 3-option question was dropped
    expect(qs.map((q) => q.type).sort()).toEqual(["mcq", "subjective"]);
    expect(mockCalls[0]).toContain("base case"); // the AI only received the lecture text
  });

  test("generated questions are only a draft: nothing is saved until the Teacher saves the quiz", async () => {
    const res = await request(app).get(`/api/courses/${offering._id}/quizzes`).set(teacher.auth);
    expect(res.body.data).toHaveLength(0);
  });

  test("a Student or another course's Teacher cannot generate questions", async () => {
    const body = { materialId, numQuestions: 2 };
    expect((await request(app).post(`/api/courses/${offering._id}/quizzes/generate`).set(student.auth).send(body)).status).toBe(403);
    expect((await request(app).post(`/api/courses/${offering._id}/quizzes/generate`).set(otherTeacher.auth).send(body)).status).toBe(403);
  });

  test("missing material or question count is rejected", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/quizzes/generate`).set(teacher.auth).send({ numQuestions: 2 });
    expect(res.status).toBe(400);
  });

  test("the Teacher saves the reviewed questions and publishes the quiz; the answer key stays hidden from students", async () => {
    const created = await request(app).post(`/api/courses/${offering._id}/quizzes`).set(teacher.auth).send({
      title: "Recursion Quiz",
      durationMinutes: 10,
      questions: [
        { type: "mcq", text: "What stops a recursive function?", options: ["Base case", "Loop", "Stack", "Heap"], correctOptionIndex: 0, topic: "Recursion" },
        { type: "subjective", text: "Explain recursion in your own words.", maxScore: 5, topic: "Recursion", modelAnswer: "A function that mockCalls itself." },
      ],
    });
    expect(created.status).toBe(201);
    quizId = created.body.data._id;
    expect((await request(app).put(`/api/quizzes/${quizId}/publish`).set(teacher.auth).send({ isPublished: true })).status).toBe(200);

    const view = await request(app).get(`/api/quizzes/${quizId}`).set(student.auth);
    expect(view.status).toBe(200);
    view.body.data.questions.forEach((q) => expect(q.correctOptionIndex).toBeUndefined());
    subjId = view.body.data.questions.find((q) => q.type === "subjective")._id;
  });

  // ---------------- Sprint 6: AI draft grade + Teacher approval (HITL)
  test("on submission the AI drafts a mark, but the written answer stays pending and does not count", async () => {
    const start = await request(app).post(`/api/quizzes/${quizId}/attempts`).set(student.auth);
    attemptId = start.body.data.attempt._id;
    await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth)
      .send({ questionId: subjId, textAnswer: "It is when a function mockCalls itself until it reaches a base case." });
    const sub = await request(app).post(`/api/attempts/${attemptId}/submit`).set(student.auth);
    expect(sub.status).toBe(200);
    await settle();

    const ans = await Answer.findOne({ attempt: attemptId, question: subjId });
    expect(ans.aiDraftScore).toBe(4);
    expect(ans.aiDraftJustification).toMatch(/base case/);
    expect(ans.gradeStatus).toBe("pending");
    expect(ans.score == null).toBe(true);
    expect((await QuizAttempt.findById(attemptId)).gradingComplete).toBe(false);
  });

  test("no student name or email was sent to the AI service", () => {
    const sent = mockCalls.join(" ");
    expect(sent).not.toMatch(/Ali Raza/);
    expect(sent).not.toMatch(/ali\.raza@test\.local/);
  });

  test("the Teacher sees the AI suggestion in Grade Approvals", async () => {
    const res = await request(app).get("/api/grading/pending").set(teacher.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].aiDraftScore).toBe(4);
  });

  test("a Student cannot approve grades", async () => {
    const ans = await Answer.findOne({ attempt: attemptId, question: subjId });
    expect((await request(app).put(`/api/grading/${ans._id}`).set(student.auth).send({ score: 5 })).status).toBe(403);
  });

  test("the Teacher changes the AI mark; the Teacher's mark becomes final, not the AI's", async () => {
    const ans = await Answer.findOne({ attempt: attemptId, question: subjId });
    const res = await request(app).put(`/api/grading/${ans._id}`).set(teacher.auth).send({ score: 3, feedback: "Give an example." });
    expect(res.status).toBe(200);
    const after = await Answer.findById(ans._id);
    expect(after.score).toBe(3);
    expect(after.aiDraftScore).toBe(4);
    expect(after.gradeStatus).toBe("graded");
    expect((await QuizAttempt.findById(attemptId)).gradingComplete).toBe(true);
  });
});
