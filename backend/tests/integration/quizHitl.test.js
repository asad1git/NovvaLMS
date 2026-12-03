const request = require("supertest");
const app = require("../../server");
const Answer = require("../../models/Answer");
const QuizAttempt = require("../../models/QuizAttempt");
const Notification = require("../../models/Notification");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll, settle,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(async () => {
  await settle();
  await disconnectTestDB();
});

/**
 * End-to-end integration of the assessment pipeline:
 * Quiz creation (US-05 path) → publish + notification → timed attempt with
 * autosave (US-08) → submission + MCQ auto-scoring → HITL grading (US-06)
 * → answer-key review.
 */
describe("Quiz → Attempt → HITL grading integration", () => {
  let teacher, student, otherStudent, offering, quizId, mcqId, subjId, attemptId;

  beforeAll(async () => {
    [teacher, student, otherStudent] = await Promise.all([makeUser("teacher"), makeUser("student"), makeUser("student")]);
    const term = await makeOpenTerm();
    offering = await makeOffering({ course: await makeCourse(), term, teacher: teacher.user });
    await enroll(student.user, offering);
    await enroll(otherStudent.user, offering);
  });

  test("teacher creates a mixed MCQ + subjective quiz (draft)", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/quizzes`).set(teacher.auth).send({
      title: "Recursion Quiz",
      durationMinutes: 10,
      questions: [
        { type: "mcq", text: "Base case stops?", options: ["recursion", "loops", "IO", "none"], correctOptionIndex: 0, topic: "Recursion", explanation: "It ends recursion." },
        { type: "subjective", text: "Explain recursion.", maxScore: 5, topic: "Recursion", modelAnswer: "A function calling itself." },
      ],
    });
    expect(res.status).toBe(201);
    quizId = res.body.data._id;
  });

  test("validation: a quiz with no questions is rejected", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/quizzes`).set(teacher.auth).send({ title: "Empty", durationMinutes: 5, questions: [] });
    expect(res.status).toBe(400);
  });

  test("a draft quiz is invisible to students (404, not 403)", async () => {
    expect((await request(app).get(`/api/quizzes/${quizId}`).set(student.auth)).status).toBe(404);
  });

  test("publishing notifies every enrolled student exactly once", async () => {
    expect((await request(app).put(`/api/quizzes/${quizId}/publish`).set(teacher.auth).send({ isPublished: true })).status).toBe(200);
    // re-publishing is a no-op transition and must not re-notify
    await request(app).put(`/api/quizzes/${quizId}/publish`).set(teacher.auth).send({ isPublished: true });
    expect(await Notification.countDocuments({ user: student.user._id })).toBe(1);
  });

  test("student view of the quiz never leaks the answer key", async () => {
    const res = await request(app).get(`/api/quizzes/${quizId}`).set(student.auth);
    expect(res.status).toBe(200);
    for (const q of res.body.data.questions) {
      expect(q.correctOptionIndex).toBeUndefined();
      expect(q.explanation).toBeUndefined();
      expect(q.modelAnswer).toBeUndefined();
    }
    [mcqId, subjId] = res.body.data.questions.map((q) => q._id);
  });

  test("teacher view DOES include the answer key", async () => {
    const res = await request(app).get(`/api/quizzes/${quizId}`).set(teacher.auth);
    expect(res.body.data.questions[0].correctOptionIndex).toBe(0);
  });

  test("start, then resume returns the same attempt (one attempt per student)", async () => {
    const first = await request(app).post(`/api/quizzes/${quizId}/attempts`).set(student.auth);
    const again = await request(app).post(`/api/quizzes/${quizId}/attempts`).set(student.auth);
    attemptId = first.body.data.attempt._id;
    expect(again.body.data.attempt._id).toBe(attemptId);
  });

  test("autosave stores answers; the answer key is not reachable before submission", async () => {
    await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth).send({ questionId: mcqId, selectedOptionIndex: 0 });
    const r = await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth).send({ questionId: subjId, textAnswer: "A function that calls itself until a base case." });
    expect(r.status).toBe(200);
    expect((await request(app).get(`/api/attempts/${attemptId}/review`).set(student.auth)).status).toBe(400);
  });

  test("another student cannot write into this attempt", async () => {
    const res = await request(app).put(`/api/attempts/${attemptId}/answers`).set(otherStudent.auth).send({ questionId: mcqId, selectedOptionIndex: 1 });
    expect([403, 404]).toContain(res.status);
  });

  test("submit: MCQ auto-scored, subjective left PENDING (AI never finalises a grade)", async () => {
    const res = await request(app).post(`/api/attempts/${attemptId}/submit`).set(student.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.score).toBe(1);
    expect(res.body.data.maxScore).toBe(6);
    expect(res.body.data.gradingComplete).toBe(false);
    await settle(); // background AI draft runs (and fails offline) without touching the real grade
    const ans = await Answer.findOne({ attempt: attemptId, question: subjId });
    expect(ans.gradeStatus).toBe("pending");
    expect(ans.score == null).toBe(true);
  });

  test("a submitted attempt cannot be edited", async () => {
    const res = await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth).send({ questionId: mcqId, selectedOptionIndex: 2 });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  test("the pending answer appears in the teacher's Grade Approvals queue", async () => {
    const res = await request(app).get("/api/grading/pending").set(teacher.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
  });

  test("HITL: out-of-range score rejected; teacher's score becomes the final grade", async () => {
    const ans = await Answer.findOne({ attempt: attemptId, question: subjId });
    expect((await request(app).put(`/api/grading/${ans._id}`).set(teacher.auth).send({ score: 9 })).status).toBe(400);
    const ok = await request(app).put(`/api/grading/${ans._id}`).set(teacher.auth).send({ score: 4, feedback: "Good, mention the base case." });
    expect(ok.status).toBe(200);
    const attempt = await QuizAttempt.findById(attemptId);
    expect(attempt.score).toBe(5);
    expect(attempt.gradingComplete).toBe(true);
    expect(await Notification.countDocuments({ user: student.user._id, type: "grade_posted" })).toBe(1);
  });

  test("after submission the student can review the answer key; others cannot", async () => {
    const res = await request(app).get(`/api/attempts/${attemptId}/review`).set(student.auth);
    expect(res.status).toBe(200);
    expect(res.body.data[0].correctOptionIndex).toBe(0);
    expect(res.body.data[0].isCorrect).toBe(true);
    expect(res.body.data[1].score).toBe(4);
    expect((await request(app).get(`/api/attempts/${attemptId}/review`).set(otherStudent.auth)).status).toBe(403);
  });

  test("analytics reflect the graded attempt by topic", async () => {
    const res = await request(app).get("/api/analytics/me").set(student.auth);
    expect(res.status).toBe(200);
    const topic = res.body.data.topics.find((t) => t.topic === "Recursion");
    expect(topic.pointsEarned).toBe(5);
    expect(topic.pointsPossible).toBe(6);
  });
});
