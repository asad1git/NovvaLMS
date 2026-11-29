const request = require("supertest");
const app = require("../../server");
const ParentLink = require("../../models/ParentLink");
const AdvisorLink = require("../../models/AdvisorLink");
const Department = require("../../models/Department");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

describe("RBAC boundaries — protect → authorize → controller ownership checks", () => {
  let admin, teacherA, teacherB, student, outsider, parent, advisor, registrar, hod;
  let offeringA, deptCS, deptEE;

  beforeAll(async () => {
    [admin, teacherA, teacherB, student, outsider, parent, advisor, registrar] = await Promise.all([
      makeUser("admin"), makeUser("teacher"), makeUser("teacher"), makeUser("student"),
      makeUser("student"), makeUser("parent"), makeUser("advisor"), makeUser("registrar"),
    ]);
    deptCS = await Department.create({ name: "Computer Science", code: "CS" });
    deptEE = await Department.create({ name: "Electrical Eng", code: "EE" });
    hod = await makeUser("hod", { department: deptCS._id });

    const term = await makeOpenTerm();
    offeringA = await makeOffering({ course: await makeCourse(), term, teacher: teacherA.user });
    await enroll(student.user, offeringA);
    await ParentLink.create({ parent: parent.user._id, student: student.user._id });
    await AdvisorLink.create({ advisor: advisor.user._id, student: student.user._id });
  });

  test("a valid STUDENT token cannot reach admin-only routes", async () => {
    expect((await request(app).post("/api/users").set(student.auth).send({})).status).toBe(403);
    expect((await request(app).post("/api/fee-challans").set(student.auth).send({})).status).toBe(403);
    expect((await request(app).post("/api/fee-challans/generate").set(student.auth).send({})).status).toBe(403);
  });

  test("a student cannot reach teacher-only routes (grading queue, quiz creation)", async () => {
    expect((await request(app).get("/api/grading/pending").set(student.auth)).status).toBe(403);
    expect((await request(app).post(`/api/courses/${offeringA._id}/quizzes`).set(student.auth).send({})).status).toBe(403);
  });

  test("a teacher cannot manage another teacher's offering", async () => {
    expect((await request(app).get(`/api/courses/${offeringA._id}/enrollments`).set(teacherB.auth)).status).toBe(403);
    expect((await request(app).get(`/api/courses/${offeringA._id}/materials`).set(teacherB.auth)).status).toBe(403);
    expect((await request(app).get(`/api/courses/${offeringA._id}/grades`).set(teacherB.auth)).status).toBe(403);
  });

  test("the owning teacher CAN see the roster", async () => {
    const res = await request(app).get(`/api/courses/${offeringA._id}/enrollments`).set(teacherA.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
  });

  test("a non-enrolled student cannot read course materials", async () => {
    expect((await request(app).get(`/api/courses/${offeringA._id}/materials`).set(outsider.auth)).status).toBe(403);
  });

  test("'my courses' is scoped per role", async () => {
    const mine = await request(app).get("/api/courses").set(teacherB.auth);
    expect(mine.body.data).toHaveLength(0);
    const enrolled = await request(app).get("/api/courses").set(student.auth);
    expect(enrolled.body.data.map((c) => String(c._id))).toEqual([String(offeringA._id)]);
  });

  test("parent: linked child allowed, unlinked student 403, student-only route 403", async () => {
    expect((await request(app).get(`/api/parent-links/${student.user._id}/analytics`).set(parent.auth)).status).toBe(200);
    expect((await request(app).get(`/api/parent-links/${outsider.user._id}/analytics`).set(parent.auth)).status).toBe(403);
    expect((await request(app).get("/api/analytics/me").set(parent.auth)).status).toBe(403);
  });

  test("parent chat for an unlinked student is refused before any AI call", async () => {
    const res = await request(app).post(`/api/parent-links/${outsider.user._id}/chat/messages`).set(parent.auth).send({ content: "hi" });
    expect(res.status).toBe(403);
  });

  test("advisor: linked advisee allowed, unlinked student 403", async () => {
    expect((await request(app).get(`/api/advisor-links/${student.user._id}/transcript`).set(advisor.auth)).status).toBe(200);
    expect((await request(app).get(`/api/advisor-links/${outsider.user._id}/transcript`).set(advisor.auth)).status).toBe(403);
    expect((await request(app).get("/api/advisor-links").set(advisor.auth)).status).toBe(403);
  });

  test("advisor sees exactly the same transcript as the student's own view", async () => {
    const own = await request(app).get("/api/transcript/me").set(student.auth);
    const viaAdvisor = await request(app).get(`/api/advisor-links/${student.user._id}/transcript`).set(advisor.auth);
    expect(viaAdvisor.body.data).toEqual(own.body.data);
  });

  test("HOD: own department report allowed, other department 403", async () => {
    expect((await request(app).get(`/api/departments/${deptCS._id}/report`).set(hod.auth)).status).toBe(200);
    expect((await request(app).get(`/api/departments/${deptEE._id}/report`).set(hod.auth)).status).toBe(403);
    expect((await request(app).post("/api/departments").set(hod.auth).send({ name: "X", code: "X" })).status).toBe(403);
  });

  test("registrar: can create terms but not user accounts or fee data", async () => {
    const term = await request(app).post("/api/terms").set(registrar.auth)
      .send({ name: "Registrar Term", startDate: "2027-01-01", endDate: "2027-05-01" });
    expect(term.status).toBe(201);
    expect((await request(app).post("/api/users").set(registrar.auth).send({})).status).toBe(403);
    expect((await request(app).get("/api/fee-challans/structures").set(registrar.auth)).status).toBe(403);
  });

  test("admin can do everything above", async () => {
    expect((await request(app).get(`/api/courses/${offeringA._id}/enrollments`).set(admin.auth)).status).toBe(200);
    expect((await request(app).get("/api/advisor-links").set(admin.auth)).status).toBe(200);
  });
});
