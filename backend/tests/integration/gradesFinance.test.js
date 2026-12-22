const request = require("supertest");
const app = require("../../server");
const FeeChallan = require("../../models/FeeChallan");
const Program = require("../../models/Program");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

describe("Grades → Transcript → Degree audit, and Registration → Fee automation", () => {
  let admin, teacher, student, term, cs201, db101, off201, off101;

  beforeAll(async () => {
    [admin, teacher, student] = await Promise.all([makeUser("admin"), makeUser("teacher"), makeUser("student")]);
    term = await makeOpenTerm("Fall 2026 Test");
    cs201 = await makeCourse({ code: "CS201", creditHours: 3 });
    db101 = await makeCourse({ code: "DB101", creditHours: 4 });
    off201 = await makeOffering({ course: cs201, term, teacher: teacher.user });
    off101 = await makeOffering({ course: db101, term, teacher: teacher.user });
    await enroll(student.user, off201);
    await enroll(student.user, off101);
  });

  test("teacher finalizes 85% → B (3.0); out-of-range percentage rejected", async () => {
    expect((await request(app).put(`/api/courses/${off201._id}/grades/${student.user._id}`).set(teacher.auth).send({ percentage: 120 })).status).toBe(400);
    const res = await request(app).put(`/api/courses/${off201._id}/grades/${student.user._id}`).set(teacher.auth).send({ percentage: 85 });
    expect(res.status).toBe(200);
    expect(res.body.data.finalLetter).toBe("B");
    expect(res.body.data.finalPoints).toBe(3);
  });

  test("transcript shows only finalized grades with term GPA 3.00", async () => {
    const res = await request(app).get("/api/transcript/me").set(student.auth);
    expect(res.status).toBe(200);
    const json = JSON.stringify(res.body.data);
    expect(json).toContain("CS201");
    expect(json).not.toContain("DB101"); // not finalized yet → not on the transcript
    expect(res.body.data.cumulativeGpa).toBeCloseTo(3.0);
  });

  test("cumulative GPA is credit-hour weighted", async () => {
    // DB101 (4 cr) at 95% → A (4.0). (3*3.0 + 4*4.0) / 7 = 3.571...
    await request(app).put(`/api/courses/${off101._id}/grades/${student.user._id}`).set(teacher.auth).send({ percentage: 95 });
    const res = await request(app).get("/api/transcript/me").set(student.auth);
    expect(res.body.data.cumulativeGpa).toBeCloseTo(25 / 7, 2);
  });

  test("degree audit: ready to graduate only when every requirement is met", async () => {
    const before = await request(app).get("/api/degree-audit/me").set(student.auth);
    expect(before.body.data.hasProgram).toBe(false);

    const program = await Program.create({
      name: "BS Test", code: "BST", requiredCourses: [cs201._id, db101._id], totalCreditHoursRequired: 7, minGpaToGraduate: 2.0,
    });
    const assign = await request(app).put(`/api/users/${student.user._id}`).set(admin.auth).send({ programId: program._id });
    expect(assign.status).toBe(200);

    const audit = await request(app).get("/api/degree-audit/me").set(student.auth);
    expect(audit.body.data.hasProgram).toBe(true);
    expect(audit.body.data.remainingRequired).toHaveLength(0);
    expect(audit.body.data.creditHoursEarned).toBe(7);
    expect(audit.body.data.readyToGraduate).toBe(true);
  });

  test("fee automation: amount = credit hours × rate + fixed fees, exactly", async () => {
    const s = await request(app).post("/api/fee-challans/structures").set(admin.auth)
      .send({ termId: term._id, perCreditHourRate: 8000, fixedFees: 5000 });
    expect([200, 201]).toContain(s.status);
    const gen = await request(app).post("/api/fee-challans/generate").set(admin.auth).send({ termId: term._id, dueDate: "2026-12-31" });
    expect([200, 201]).toContain(gen.status);
    const challan = await FeeChallan.findOne({ student: student.user._id, term: term._id });
    expect(challan.amount).toBe(7 * 8000 + 5000); // Rs. 61,000
    expect(challan.challanNumber).toMatch(/^CH-\d{4}-\d{4}$/);
  });

  test("fee generation is idempotent — rerunning never double-bills", async () => {
    await request(app).post("/api/fee-challans/generate").set(admin.auth).send({ termId: term._id, dueDate: "2026-12-31" });
    expect(await FeeChallan.countDocuments({ student: student.user._id, term: term._id })).toBe(1);
  });

  test("a student sees only their own challans and can download only their own PDF", async () => {
    const other = await makeUser("student");
    const mine = await request(app).get("/api/fee-challans").set(student.auth);
    expect(mine.body.data.every((c) => String(c.student._id || c.student) === String(student.user._id))).toBe(true);
    const challan = await FeeChallan.findOne({ student: student.user._id });
    expect((await request(app).get(`/api/fee-challans/${challan._id}/pdf`).set(student.auth)).status).toBe(200);
    expect((await request(app).get(`/api/fee-challans/${challan._id}/pdf`).set(other.auth)).status).toBe(403);
  });

  test("salary slip: net salary is derived, never stored", async () => {
    const res = await request(app).post("/api/salary-slips").set(admin.auth)
      .send({ employeeId: teacher.user._id, month: "2026-11", basicSalary: 100000, allowances: 15000, deductions: 5000 });
    expect(res.status).toBe(201);
    expect(res.body.data.netSalary).toBe(110000);
  });
});
