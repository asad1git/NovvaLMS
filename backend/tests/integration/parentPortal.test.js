const request = require("supertest");
const app = require("../../server");
const ParentLink = require("../../models/ParentLink");
const Assignment = require("../../models/Assignment");
const AssignmentSubmission = require("../../models/AssignmentSubmission");
const AttendanceSession = require("../../models/AttendanceSession");
const AttendanceRecord = require("../../models/AttendanceRecord");
const FeeChallan = require("../../models/FeeChallan");
const { connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

const DAY = 864e5;

/** Parent portal: a linked child's attendance, assignments, fees and upcoming deadlines. */
describe("Parent portal child views", () => {
  let admin, teacher, parent, otherParent, child, otherChild, offering, challan;

  beforeAll(async () => {
    admin = await makeUser("admin");
    teacher = await makeUser("teacher");
    parent = await makeUser("parent");
    otherParent = await makeUser("parent");
    child = await makeUser("student");
    otherChild = await makeUser("student");
    const term = await makeOpenTerm("Parent Portal Term");
    const course = await makeCourse({ title: "Parent Course", code: `PP${Date.now() % 100000}` });
    offering = await makeOffering({ course, term, teacher: teacher.user });
    await enroll(child.user, offering);
    await enroll(otherChild.user, offering);

    // attendance: child present, late, absent -> 2/3 attended
    for (const [i, status] of ["present", "late", "absent"].entries()) {
      const s = await AttendanceSession.create({ courseOffering: offering._id, date: new Date(Date.now() - (i + 1) * DAY), createdBy: teacher.user._id });
      await AttendanceRecord.create({ session: s._id, student: child.user._id, status });
      await AttendanceRecord.create({ session: s._id, student: otherChild.user._id, status: "present" });
    }

    const base = { courseOffering: offering._id, createdBy: teacher.user._id, maxScore: 10, fileName: "q.pdf", fileUrl: "q.pdf", fileType: "pdf", fileSize: 10 };
    const graded = await Assignment.create({ ...base, title: "Graded one", dueDate: new Date(Date.now() - 5 * DAY) });
    const pendingDraft = await Assignment.create({ ...base, title: "Pending one", dueDate: new Date(Date.now() - 4 * DAY) });
    await Assignment.create({ ...base, title: "Missed one", dueDate: new Date(Date.now() - 3 * DAY) });
    await Assignment.create({ ...base, title: "Future one", dueDate: new Date(Date.now() + 3 * DAY) });
    const sub = { student: child.user._id, fileName: "a.pdf", fileUrl: "a.pdf", fileType: "pdf", fileSize: 10, submittedAt: new Date(Date.now() - 6 * DAY) };
    await AssignmentSubmission.create({ ...sub, assignment: graded._id, isLate: false, gradeStatus: "graded", score: 8, feedback: "Good", aiDraftScore: 6 });
    await AssignmentSubmission.create({ ...sub, assignment: pendingDraft._id, isLate: true, gradeStatus: "pending", aiDraftScore: 9 });

    challan = await FeeChallan.create({ student: child.user._id, challanNumber: `CH-PP-${Date.now()}`, amount: 50000, dueDate: new Date(Date.now() - DAY) });
    await FeeChallan.create({ student: child.user._id, challanNumber: `CH-PP2-${Date.now()}`, amount: 20000, dueDate: new Date(Date.now() + 10 * DAY), status: "paid" });
    await FeeChallan.create({ student: otherChild.user._id, challanNumber: `CH-PP3-${Date.now()}`, amount: 99000, dueDate: new Date(Date.now() + 2 * DAY) });
  });

  test("admin links a parent with a relation; my-children returns it", async () => {
    const res = await request(app).post("/api/parent-links").set(admin.auth).send({ parentId: parent.user._id, studentId: child.user._id, relation: "mother" });
    expect(res.status).toBe(201);
    expect(res.body.data.relation).toBe("mother");
    const bad = await request(app).post("/api/parent-links").set(admin.auth).send({ parentId: otherParent.user._id, studentId: child.user._id, relation: "uncle" });
    expect(bad.status).toBe(400);
    const kids = await request(app).get("/api/parent-links/my-children").set(parent.auth);
    expect(kids.body.data).toHaveLength(1);
    expect(kids.body.data[0].relation).toBe("mother");
  });

  test("an unlinked parent and a student get 403 on every child view", async () => {
    for (const path of ["attendance", "assignments", "fees", "upcoming"]) {
      const other = await request(app).get(`/api/parent-links/${child.user._id}/${path}`).set(otherParent.auth);
      expect(other.status).toBe(403);
      const stu = await request(app).get(`/api/parent-links/${child.user._id}/${path}`).set(child.auth);
      expect(stu.status).toBe(403);
    }
  });

  test("attendance counts only the child's own records", async () => {
    const res = await request(app).get(`/api/parent-links/${child.user._id}/attendance`).set(parent.auth);
    expect(res.status).toBe(200);
    const c = res.body.data.courses.find((x) => String(x.offeringId) === String(offering._id));
    expect(c.totalSessions).toBe(3);
    expect(c.present).toBe(1);
    expect(c.late).toBe(1);
    expect(c.absent).toBe(1);
    expect(c.percentage).toBe(66.7);
    expect(res.body.data.overall.percentage).toBe(66.7);
  });

  test("assignments show status and only the teacher's final grade, never the AI draft", async () => {
    const res = await request(app).get(`/api/parent-links/${child.user._id}/assignments`).set(parent.auth);
    expect(res.status).toBe(200);
    const byTitle = Object.fromEntries(res.body.data.assignments.map((a) => [a.title, a]));
    expect(byTitle["Graded one"]).toMatchObject({ status: "graded", score: 8, feedback: "Good" });
    expect(byTitle["Pending one"]).toMatchObject({ status: "submitted_late", score: null, isLate: true });
    expect(byTitle["Missed one"].status).toBe("missing");
    expect(byTitle["Future one"].status).toBe("not_submitted");
    expect(JSON.stringify(res.body)).not.toContain("aiDraft");
    expect(res.body.data.summary).toMatchObject({ total: 4, graded: 1, submitted: 1, late: 1, missing: 1, upcoming: 1 });
  });

  test("fees list only the child's challans with an unpaid/overdue summary", async () => {
    const res = await request(app).get(`/api/parent-links/${child.user._id}/fees`).set(parent.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.challans).toHaveLength(2);
    expect(res.body.data.summary).toMatchObject({ total: 2, unpaidCount: 1, unpaidAmount: 50000, overdueCount: 1 });
  });

  test("a linked parent can download the child's challan PDF; an unlinked parent cannot", async () => {
    const ok = await request(app).get(`/api/fee-challans/${challan._id}/pdf`).set(parent.auth);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toContain("pdf");
    const no = await request(app).get(`/api/fee-challans/${challan._id}/pdf`).set(otherParent.auth);
    expect(no.status).toBe(403);
  });

  test("upcoming is the child's own feed", async () => {
    const res = await request(app).get(`/api/parent-links/${child.user._id}/upcoming`).set(parent.auth);
    expect(res.status).toBe(200);
    const titles = res.body.data.items.map((i) => i.title);
    expect(titles).toContain("Future one");
    expect(res.body.data.items.some((i) => i.type === "fee_due" && i.amount === 99000)).toBe(false);
  });

  test("unlinking removes access", async () => {
    const link = await ParentLink.findOne({ parent: parent.user._id, student: child.user._id });
    const del = await request(app).delete(`/api/parent-links/${link._id}`).set(admin.auth);
    expect(del.status).toBe(200);
    const res = await request(app).get(`/api/parent-links/${child.user._id}/fees`).set(parent.auth);
    expect(res.status).toBe(403);
  });
});
