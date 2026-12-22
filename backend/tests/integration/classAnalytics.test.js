const request = require("supertest");
const app = require("../../server");
const Quiz = require("../../models/Quiz");
const Question = require("../../models/Question");
const QuizAttempt = require("../../models/QuizAttempt");
const Answer = require("../../models/Answer");
const Assignment = require("../../models/Assignment");
const AssignmentSubmission = require("../../models/AssignmentSubmission");
const AttendanceSession = require("../../models/AttendanceSession");
const AttendanceRecord = require("../../models/AttendanceRecord");
const { csvCell } = require("../../controllers/classAnalyticsController");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

// Collect the raw response bytes, so the UTF-8 BOM can be asserted exactly.
const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/**
 * Small hand-computed fixture — every expected number below is worked out
 * by hand in the comments, so a regression in any aggregation rule shows
 * up as a concrete mismatch.
 *
 * Quiz "Midterm": Q1 mcq (Recursion, key 0), Q2 subjective /4 (Recursion),
 * Q3 mcq (Stacks, key 2). Max 6.
 *   Alice: Q1 ✓, Q2 graded 4, Q3 ✓        → 6/6, complete
 *   Bob:   Q1 ✗(1), Q2 graded 1, Q3 ✗(1)  → 1/6, complete
 *   Carol: Q1 ✗(1), Q2 PENDING, Q3 ✓      → incomplete (excluded from averages)
 * Assignment "HW1" /10: Alice graded 8, Bob pending, Carol none.
 * Attendance (2 sessions): Alice P,P · Bob A,L · Carol P,A → 4/6 present.
 */
describe("Teacher class analytics + gradebook export", () => {
  let admin, teacher, otherTeacher, alice, bob, carol, offering, q1, q2, q3;

  beforeAll(async () => {
    [admin, teacher, otherTeacher] = await Promise.all([makeUser("admin"), makeUser("teacher"), makeUser("teacher")]);
    alice = await makeUser("student", { name: "Alice Ahmed" });
    bob = await makeUser("student", { name: "Bob Butt" });
    carol = await makeUser("student", { name: 'Carol "CJ", Jr' });
    const term = await makeOpenTerm("Spring 2027");
    offering = await makeOffering({
      course: await makeCourse({ code: "CS301", title: "Algorithms" }),
      term,
      teacher: teacher.user,
      sectionLabel: "A",
    });
    for (const s of [alice, bob, carol]) await enroll(s.user, offering);

    const quiz = await Quiz.create({
      courseOffering: offering._id, title: "Midterm", createdBy: teacher.user._id, durationMinutes: 10, isPublished: true,
    });
    q1 = await Question.create({ quiz: quiz._id, type: "mcq", text: "Q1", options: ["a", "b", "c", "d"], correctOptionIndex: 0, topic: "Recursion", order: 0 });
    q2 = await Question.create({ quiz: quiz._id, type: "subjective", text: "Q2", maxScore: 4, topic: "Recursion", order: 1 });
    q3 = await Question.create({ quiz: quiz._id, type: "mcq", text: "Q3", options: ["a", "b", "c", "d"], correctOptionIndex: 2, topic: "Stacks", order: 2 });

    const attempt = async (student, score, gradingComplete, ans) => {
      const a = await QuizAttempt.create({
        quiz: quiz._id, student: student.user._id, submittedAt: new Date(), score, maxScore: 6, totalQuestions: 3, gradingComplete,
      });
      await Answer.create([
        { attempt: a._id, question: q1._id, selectedOptionIndex: ans[0] },
        ans[1] === null
          ? { attempt: a._id, question: q2._id, textAnswer: "...", gradeStatus: "pending" }
          : { attempt: a._id, question: q2._id, textAnswer: "...", gradeStatus: "graded", score: ans[1] },
        { attempt: a._id, question: q3._id, selectedOptionIndex: ans[2] },
      ]);
    };
    await attempt(alice, 6, true, [0, 4, 2]);
    await attempt(bob, 1, true, [1, 1, 1]);
    await attempt(carol, 1, false, [1, null, 2]);

    const file = { fileName: "hw.pdf", fileUrl: "hw.pdf", fileType: "pdf", fileSize: 10 };
    const hw = await Assignment.create({
      courseOffering: offering._id, createdBy: teacher.user._id, title: "HW1", dueDate: new Date(Date.now() + 864e5), maxScore: 10, ...file,
    });
    await AssignmentSubmission.create([
      { assignment: hw._id, student: alice.user._id, ...file, submittedAt: new Date(), isLate: false, gradeStatus: "graded", score: 8 },
      { assignment: hw._id, student: bob.user._id, ...file, submittedAt: new Date(), isLate: false, gradeStatus: "pending" },
    ]);

    const s1 = await AttendanceSession.create({ courseOffering: offering._id, date: new Date(), createdBy: teacher.user._id });
    const s2 = await AttendanceSession.create({ courseOffering: offering._id, date: new Date(), createdBy: teacher.user._id });
    await AttendanceRecord.create([
      { session: s1._id, student: alice.user._id, status: "present" },
      { session: s2._id, student: alice.user._id, status: "present" },
      { session: s1._id, student: bob.user._id, status: "absent" },
      { session: s2._id, student: bob.user._id, status: "late" },
      { session: s1._id, student: carol.user._id, status: "present" },
      { session: s2._id, student: carol.user._id, status: "absent" },
    ]);

    // Alice's final grade, finalized through the real HITL endpoint.
    await request(app).put(`/api/courses/${offering._id}/grades/${alice.user._id}`).set(teacher.auth).send({ percentage: 88 });
  });

  describe("GET /api/courses/:id/analytics", () => {
    let data;
    beforeAll(async () => {
      const res = await request(app).get(`/api/courses/${offering._id}/analytics`).set(teacher.auth);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      data = res.body.data;
    });

    test("per-quiz summary excludes the attempt still awaiting HITL grading", () => {
      const [quiz] = data.quizzes;
      expect(quiz).toMatchObject({
        title: "Midterm", maxScore: 6, attempts: 3, gradedAttempts: 2, pendingGrading: 1,
        averagePercentage: 58.3, // (6 + 1) / 12
        highestPercentage: 100,
        lowestPercentage: 16.7,
      });
    });

    test("item analysis: MCQ % correct + most common wrong option, subjective average, hardest first", () => {
      expect(data.items.map((i) => i.text)).toEqual(["Q1", "Q2", "Q3"]); // 33.3% < 62.5% < 66.7%
      const [i1, i2, i3] = data.items;
      expect(i1).toMatchObject({ responses: 3, correctCount: 1, percentage: 33.3 });
      expect(i1.mostCommonWrongOption).toEqual({ index: 1, text: "b", count: 2 });
      // Carol's pending answer is excluded: (4 + 1) / 2 answers
      expect(i2).toMatchObject({ type: "subjective", responses: 2, pendingGrading: 1, averageScore: 2.5, percentage: 62.5 });
      expect(i3).toMatchObject({ correctCount: 2, percentage: 66.7 });
    });

    test("per-topic class average follows the same rules as student analytics", () => {
      // Recursion: Q1 1/3 + Q2 5/8 (pending excluded, else /12) → 6/11
      expect(data.topics).toEqual([
        { topic: "Recursion", pointsEarned: 6, pointsPossible: 11, answersResolved: 5, percentage: 54.5 },
        { topic: "Stacks", pointsEarned: 2, pointsPossible: 3, answersResolved: 3, percentage: 66.7 },
      ]);
    });

    test("students needing attention, class average and attendance", () => {
      // Alice (6+8)/16 = 87.5, Bob 1/6 = 16.7 (pending HW excluded), Carol: nothing settled → null
      expect(data.studentsNeedingAttention).toHaveLength(1);
      expect(data.studentsNeedingAttention[0]).toMatchObject({ percentage: 16.7, attendancePercentage: 50 });
      expect(data.studentsNeedingAttention[0].student.name).toBe("Bob Butt");
      expect(data.overview).toMatchObject({
        enrolledStudents: 3,
        studentsWithGrades: 2,
        classAverage: 52.1,
        pendingQuizGrading: 1,
        pendingAssignmentGrading: 1,
        attendanceSessions: 2,
        attendanceAverage: 66.7,
      });
    });

    test("item analysis never exposes the raw answer key field", () => {
      for (const i of data.items) expect(i.correctOptionIndex).toBeUndefined();
    });
  });

  describe("RBAC", () => {
    test("admin can read analytics", async () => {
      expect((await request(app).get(`/api/courses/${offering._id}/analytics`).set(admin.auth)).status).toBe(200);
    });

    test("a teacher who doesn't teach this offering gets 403 on both endpoints", async () => {
      expect((await request(app).get(`/api/courses/${offering._id}/analytics`).set(otherTeacher.auth)).status).toBe(403);
      expect((await request(app).get(`/api/courses/${offering._id}/gradebook.csv`).set(otherTeacher.auth)).status).toBe(403);
    });

    test("an enrolled student gets 403 on both endpoints", async () => {
      expect((await request(app).get(`/api/courses/${offering._id}/analytics`).set(alice.auth)).status).toBe(403);
      expect((await request(app).get(`/api/courses/${offering._id}/gradebook.csv`).set(alice.auth)).status).toBe(403);
    });

    test("no token → 401", async () => {
      expect((await request(app).get(`/api/courses/${offering._id}/analytics`)).status).toBe(401);
    });
  });

  describe("GET /api/courses/:id/gradebook.csv", () => {
    let res, lines;
    beforeAll(async () => {
      res = await request(app).get(`/api/courses/${offering._id}/gradebook.csv`).set(teacher.auth).buffer(true).parse(binary);
      const text = res.body.toString("utf8");
      lines = text.replace(/^\uFEFF/, "").split("\r\n");
    });

    test("headers: CSV content type and a sensible attachment filename", () => {
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/^text\/csv; charset=utf-8/);
      expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="gradebook_CS301_A_Spring-2027_\d{4}-\d{2}-\d{2}\.csv"/);
    });

    test("starts with a UTF-8 BOM so Excel opens it cleanly", () => {
      expect([...res.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    });

    test("one row per enrolled student with quiz, assignment, attendance and final grade columns", () => {
      expect(lines[0]).toBe(
        "Student Name,Email,Quiz: Midterm (out of 6),Assignment: HW1 (out of 10),Attendance %,Final Grade,Final %"
      );
      expect(lines.filter(Boolean)).toHaveLength(4);
      expect(lines[1]).toMatch(/^Alice Ahmed,[^,]+,6,8,100,[A-F][+-]?,88$/);
      expect(lines[2]).toBe(`Bob Butt,${bob.user.email},1,Pending review,50,,`);
      // embedded quotes doubled, field with a comma quoted; pending quiz not shown as a provisional number
      expect(lines[3]).toBe(`"Carol ""CJ"", Jr",${carol.user.email},Pending review,Not submitted,50,,`);
    });
  });

  test("csvCell guards against spreadsheet formula injection", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
  });
});
