const request = require("supertest");
const app = require("../../server");
const Answer = require("../../models/Answer");
const Quiz = require("../../models/Quiz");
const QuizAttempt = require("../../models/QuizAttempt");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll, settle,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(async () => {
  await settle();
  await disconnectTestDB();
});

const HOUR = 3600 * 1000;
const mcq = (i, topic = "General") => ({
  type: "mcq",
  text: `Question ${i}: pick option ${i % 4}`,
  options: [`q${i}-a`, `q${i}-b`, `q${i}-c`, `q${i}-d`],
  correctOptionIndex: i % 4,
  topic,
});

async function createPublishedQuiz(offering, teacher, extra = {}, questions = [mcq(0)]) {
  const res = await request(app)
    .post(`/api/courses/${offering._id}/quizzes`)
    .set(teacher.auth)
    .send({ title: "Integrity Quiz", durationMinutes: 10, questions, ...extra });
  expect(res.status).toBe(201);
  await request(app).put(`/api/quizzes/${res.body.data._id}/publish`).set(teacher.auth).send({ isPublished: true });
  return res.body.data;
}

describe("Quiz availability window", () => {
  let teacher, otherTeacher, student, offering;

  beforeAll(async () => {
    [teacher, otherTeacher, student] = await Promise.all([makeUser("teacher"), makeUser("teacher"), makeUser("student")]);
    offering = await makeOffering({ course: await makeCourse(), term: await makeOpenTerm(), teacher: teacher.user });
    await enroll(student.user, offering);
  });

  test("an inverted window is rejected at creation", async () => {
    const res = await request(app).post(`/api/courses/${offering._id}/quizzes`).set(teacher.auth).send({
      title: "Bad window", durationMinutes: 5, questions: [mcq(1)],
      availableFrom: new Date(Date.now() + 2 * HOUR), availableUntil: new Date(Date.now() + HOUR),
    });
    expect(res.status).toBe(400);
  });

  test("BEFORE availableFrom: a student cannot start (403 with a clear message)", async () => {
    const quiz = await createPublishedQuiz(offering, teacher, { availableFrom: new Date(Date.now() + HOUR) });
    const res = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(student.auth);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not open yet/i);
    expect(await QuizAttempt.countDocuments({ quiz: quiz._id })).toBe(0);
  });

  test("AFTER availableUntil: a student cannot start (403)", async () => {
    const quiz = await createPublishedQuiz(offering, teacher, {
      availableFrom: new Date(Date.now() - 2 * HOUR), availableUntil: new Date(Date.now() - HOUR),
    });
    const res = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(student.auth);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/closed/i);
  });

  test("DURING the window: start works; the window closing mid-attempt doesn't cut the student off; the attempt's own time limit still does", async () => {
    const quiz = await createPublishedQuiz(offering, teacher, {
      availableFrom: new Date(Date.now() - HOUR), availableUntil: new Date(Date.now() + HOUR),
    });
    const start = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(student.auth);
    expect(start.status).toBe(200);
    const attemptId = start.body.data.attempt._id;
    const qId = start.body.data.questions[0]._id;

    // Window closes while the attempt is in progress.
    await Quiz.updateOne({ _id: quiz._id }, { availableFrom: new Date(Date.now() - 2 * HOUR), availableUntil: new Date(Date.now() - 1000) });
    const resume = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(student.auth);
    expect(resume.status).toBe(200);
    expect(resume.body.data.attempt._id).toBe(attemptId);
    const save = await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth).send({ questionId: qId, selectedOptionIndex: 0 });
    expect(save.status).toBe(200);

    // Past BOTH the window and the attempt's own time limit → autosave rejected.
    await QuizAttempt.updateOne({ _id: attemptId }, { startedAt: new Date(Date.now() - 11 * 60 * 1000) });
    const late = await request(app).put(`/api/attempts/${attemptId}/answers`).set(student.auth).send({ questionId: qId, selectedOptionIndex: 1 });
    expect(late.status).toBe(400);
    expect(late.body.message).toMatch(/time limit/i);
    // The answer saved in time is the one that counts on (auto-)submit.
    const submit = await request(app).post(`/api/attempts/${attemptId}/submit`).set(student.auth);
    expect(submit.status).toBe(200);
    expect(submit.body.data.score).toBe(1);
  });

  test("the student's quiz list exposes the window and their own attempt status", async () => {
    const res = await request(app).get(`/api/courses/${offering._id}/quizzes`).set(student.auth);
    expect(res.status).toBe(200);
    const statuses = res.body.data.map((q) => q.myAttemptStatus);
    expect(statuses).toContain("submitted"); // the DURING quiz above
    expect(statuses).toContain(null); // the never-started ones
    expect(res.body.data.every((q) => "availableFrom" in q && "availableUntil" in q)).toBe(true);
  });

  test("teacher can edit the window/shuffle via the settings endpoint; others cannot", async () => {
    const quiz = await createPublishedQuiz(offering, teacher);
    const until = new Date(Date.now() + 3 * HOUR).toISOString();
    const ok = await request(app).put(`/api/quizzes/${quiz._id}/settings`).set(teacher.auth).send({ availableUntil: until, shuffleOptions: true });
    expect(ok.status).toBe(200);
    expect(ok.body.data.availableUntil).toBe(until);
    expect(ok.body.data.shuffleOptions).toBe(true);
    const cleared = await request(app).put(`/api/quizzes/${quiz._id}/settings`).set(teacher.auth).send({ availableUntil: null });
    expect(cleared.body.data.availableUntil).toBeNull();
    const bad = await request(app).put(`/api/quizzes/${quiz._id}/settings`).set(teacher.auth)
      .send({ availableFrom: new Date(Date.now() + 2 * HOUR), availableUntil: new Date(Date.now() + HOUR) });
    expect(bad.status).toBe(400);
    expect((await request(app).put(`/api/quizzes/${quiz._id}/settings`).set(otherTeacher.auth).send({ shuffleOptions: false })).status).toBe(403);
    expect((await request(app).put(`/api/quizzes/${quiz._id}/settings`).set(student.auth).send({ shuffleOptions: false })).status).toBe(403);
  });
});

describe("Per-attempt shuffling", () => {
  let teacher, s1, s2, offering, quiz, keyByText;
  const QUESTIONS = Array.from({ length: 6 }, (_, i) => mcq(i));

  beforeAll(async () => {
    [teacher, s1, s2] = await Promise.all([makeUser("teacher"), makeUser("student"), makeUser("student")]);
    offering = await makeOffering({ course: await makeCourse(), term: await makeOpenTerm(), teacher: teacher.user });
    await enroll(s1.user, offering);
    await enroll(s2.user, offering);
    quiz = await createPublishedQuiz(offering, teacher, { shuffleQuestions: true, shuffleOptions: true }, QUESTIONS);
    keyByText = new Map(QUESTIONS.map((q) => [q.text, q]));
  });

  const layout = (data) => data.questions.map((q) => `${q.text}|${q.options.join(",")}`);

  test("order is stable for one attempt across resume, never leaks the key, and differs between students", async () => {
    const a1 = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(s1.auth);
    const a1again = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(s1.auth);
    const a2 = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(s2.auth);
    expect(layout(a1again.body.data)).toEqual(layout(a1.body.data));
    expect(layout(a2.body.data)).not.toEqual(layout(a1.body.data));
    for (const q of a1.body.data.questions) {
      expect(q.correctOptionIndex).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }
    // Options really are shuffled (not identity) for at least one question.
    const shuffled = a1.body.data.questions.some((q) => q.options.join() !== keyByText.get(q.text).options.join());
    expect(shuffled).toBe(true);
    // The same set of questions/options is shown — just re-ordered.
    expect(a1.body.data.questions.map((q) => q.text).sort()).toEqual(QUESTIONS.map((q) => q.text).sort());
  });

  test("answers are stored in the ORIGINAL index space, so scoring, resume and review are all correct", async () => {
    const start = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(s1.auth);
    const attemptId = start.body.data.attempt._id;
    const displayed = start.body.data.questions;

    // Answer every question correctly by DISPLAYED position, except the first (deliberately wrong).
    const picks = {};
    for (const [i, q] of displayed.entries()) {
      const key = keyByText.get(q.text);
      const correctText = key.options[key.correctOptionIndex];
      let displayIdx = q.options.indexOf(correctText);
      if (i === 0) displayIdx = (displayIdx + 1) % 4;
      picks[q._id] = displayIdx;
      const r = await request(app).put(`/api/attempts/${attemptId}/answers`).set(s1.auth).send({ questionId: q._id, selectedOptionIndex: displayIdx });
      expect(r.status).toBe(200);
      expect(r.body.data.selectedOptionIndex).toBe(displayIdx); // echoed back in display space
    }

    // Stored index == the option's original position.
    for (const q of displayed) {
      const ans = await Answer.findOne({ attempt: attemptId, question: q._id });
      const key = keyByText.get(q.text);
      expect(key.options[ans.selectedOptionIndex]).toBe(q.options[picks[q._id]]);
    }

    // Resume re-highlights the same displayed choices.
    const resume = await request(app).post(`/api/quizzes/${quiz._id}/attempts`).set(s1.auth);
    for (const a of resume.body.data.answers) expect(a.selectedOptionIndex).toBe(picks[String(a.question)]);

    const submit = await request(app).post(`/api/attempts/${attemptId}/submit`).set(s1.auth);
    expect(submit.body.data.score).toBe(5);
    expect(submit.body.data.maxScore).toBe(6);

    const review = await request(app).get(`/api/attempts/${attemptId}/review`).set(s1.auth);
    expect(review.status).toBe(200);
    expect(review.body.data.map((q) => q.text)).toEqual(displayed.map((q) => q.text)); // same order the student saw
    for (const [i, r] of review.body.data.entries()) {
      const key = keyByText.get(r.text);
      expect(r.options[r.correctOptionIndex]).toBe(key.options[key.correctOptionIndex]);
      expect(r.studentSelectedOptionIndex).toBe(picks[r._id]);
      expect(r.isCorrect).toBe(i !== 0);
    }
  });

  test("teacher results reflect the same score (original-space data unchanged)", async () => {
    const res = await request(app).get(`/api/quizzes/${quiz._id}/attempts`).set(teacher.auth);
    const row = res.body.data.find((a) => String(a.student._id) === String(s1.user._id));
    expect(row.score).toBe(5);
  });
});

describe("Question bank", () => {
  let teacherA, teacherB, admin, student, offA1, offA2, offB;

  beforeAll(async () => {
    [teacherA, teacherB, admin, student] = await Promise.all([
      makeUser("teacher"), makeUser("teacher"), makeUser("admin"), makeUser("student"),
    ]);
    const term = await makeOpenTerm();
    offA1 = await makeOffering({ course: await makeCourse(), term, teacher: teacherA.user });
    offA2 = await makeOffering({ course: await makeCourse(), term, teacher: teacherA.user });
    offB = await makeOffering({ course: await makeCourse(), term, teacher: teacherB.user });
    await enroll(student.user, offA1);
    await createPublishedQuiz(offA1, teacherA, {}, [{ ...mcq(1, "Arrays"), text: "A1 arrays question" }]);
    await createPublishedQuiz(offA2, teacherA, {}, [
      { type: "subjective", text: "A2 explain recursion", maxScore: 5, topic: "Recursion", modelAnswer: "Calls itself." },
    ]);
    await createPublishedQuiz(offB, teacherB, {}, [{ ...mcq(2, "Arrays"), text: "B secret question" }]);
  });

  test("a teacher sees questions from every offering they teach, with answer keys — never another teacher's", async () => {
    const res = await request(app).get(`/api/courses/${offA1._id}/question-bank`).set(teacherA.auth);
    expect(res.status).toBe(200);
    const texts = res.body.data.questions.map((q) => q.text).sort();
    expect(texts).toEqual(["A1 arrays question", "A2 explain recursion"]);
    const mcqQ = res.body.data.questions.find((q) => q.type === "mcq");
    expect(mcqQ.correctOptionIndex).toBe(1);
    const subj = res.body.data.questions.find((q) => q.type === "subjective");
    expect(subj.modelAnswer).toBe("Calls itself.");
    expect(res.body.data.topics).toEqual(["Arrays", "Recursion"]);
  });

  test("text and topic filters narrow the results", async () => {
    const byTopic = await request(app).get(`/api/courses/${offA1._id}/question-bank?topic=recursion`).set(teacherA.auth);
    expect(byTopic.body.data.questions.map((q) => q.text)).toEqual(["A2 explain recursion"]);
    const byText = await request(app).get(`/api/courses/${offA1._id}/question-bank?q=ARRAYS`).set(teacherA.auth);
    expect(byText.body.data.questions.map((q) => q.text)).toEqual(["A1 arrays question"]);
    const regexy = await request(app).get(`/api/courses/${offA1._id}/question-bank?q=${encodeURIComponent(".*(")}`).set(teacherA.auth);
    expect(regexy.status).toBe(200);
    expect(regexy.body.data.questions).toHaveLength(0);
  });

  test("RBAC: another teacher gets 403 on this offering's bank; a student gets 403; admin is allowed", async () => {
    expect((await request(app).get(`/api/courses/${offA1._id}/question-bank`).set(teacherB.auth)).status).toBe(403);
    expect((await request(app).get(`/api/courses/${offA1._id}/question-bank`).set(student.auth)).status).toBe(403);
    expect((await request(app).get(`/api/courses/${offA1._id}/question-bank`)).status).toBe(401);
    const asB = await request(app).get(`/api/courses/${offB._id}/question-bank`).set(teacherB.auth);
    expect(asB.body.data.questions.map((q) => q.text)).toEqual(["B secret question"]);
    const asAdmin = await request(app).get(`/api/courses/${offA1._id}/question-bank`).set(admin.auth);
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.data.questions).toHaveLength(2);
  });
});
