const request = require("supertest");
const app = require("../../server");
const Term = require("../../models/Term");
const Assignment = require("../../models/Assignment");
const FeeChallan = require("../../models/FeeChallan");
const AssignmentSubmission = require("../../models/AssignmentSubmission");
const Notification = require("../../models/Notification");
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

const DAY = 864e5;

/**
 * Current vs past terms on the course list, course announcements (RBAC +
 * notifications), and the role-scoped calendar feed.
 */
describe("Terms, announcements and calendar", () => {
  let teacher, otherTeacher, student, otherStudent, outsider;
  let currentOffering, pastOffering, otherOffering;

  beforeAll(async () => {
    teacher = await makeUser("teacher");
    otherTeacher = await makeUser("teacher");
    student = await makeUser("student");
    otherStudent = await makeUser("student");
    outsider = await makeUser("student");

    const current = await makeOpenTerm("Calendar Current Term");
    const past = await Term.create({
      name: "Calendar Past Term",
      startDate: new Date(Date.now() - 300 * DAY),
      endDate: new Date(Date.now() - 150 * DAY),
      isActive: false,
    });

    currentOffering = await makeOffering({
      course: await makeCourse({ code: "CAL101" }),
      term: current,
      teacher: teacher.user,
      schedule: [{ dayOfWeek: 1, startTime: "09:00", endTime: "10:30", room: "B-12" }],
    });
    pastOffering = await makeOffering({
      course: await makeCourse({ code: "CAL099" }),
      term: past,
      teacher: teacher.user,
      schedule: [{ dayOfWeek: 2, startTime: "11:00", endTime: "12:00" }],
    });
    otherOffering = await makeOffering({
      course: await makeCourse({ code: "CAL202" }),
      term: current,
      teacher: otherTeacher.user,
      schedule: [{ dayOfWeek: 3, startTime: "14:00", endTime: "15:00" }],
    });

    await enroll(student.user, currentOffering);
    await enroll(student.user, pastOffering);
    await enroll(otherStudent.user, currentOffering);
    await enroll(otherStudent.user, otherOffering);

    const base = { fileName: "q.pdf", fileUrl: "q.pdf", fileType: "pdf", fileSize: 10, maxScore: 10 };
    const dueSoon = await Assignment.create({ ...base, courseOffering: currentOffering._id, createdBy: teacher.user._id, title: "Mine Due Soon", dueDate: new Date(Date.now() + 3 * DAY) });
    await AssignmentSubmission.create({ assignment: dueSoon._id, student: otherStudent.user._id, fileName: "a.pdf", fileUrl: "a.pdf", fileType: "pdf", fileSize: 10, submittedAt: new Date(), isLate: false });
    await Assignment.create({ ...base, courseOffering: currentOffering._id, createdBy: teacher.user._id, title: "Far Future", dueDate: new Date(Date.now() + 80 * DAY) });
    await Assignment.create({ ...base, courseOffering: otherOffering._id, createdBy: otherTeacher.user._id, title: "Not Mine", dueDate: new Date(Date.now() + 4 * DAY) });

    await FeeChallan.create({ student: student.user._id, challanNumber: "CH-CAL-1", amount: 5000, dueDate: new Date(Date.now() + 5 * DAY) });
    await FeeChallan.create({ student: student.user._id, challanNumber: "CH-CAL-2", amount: 5000, dueDate: new Date(Date.now() + 6 * DAY), status: "paid" });
    await FeeChallan.create({ student: otherStudent.user._id, challanNumber: "CH-CAL-3", amount: 7000, dueDate: new Date(Date.now() + 5 * DAY) });
  });

  describe("course list term flags", () => {
    test("each course carries its term name and whether the term is current", async () => {
      const res = await request(app).get("/api/courses").set(student.auth);
      expect(res.status).toBe(200);
      const byId = new Map(res.body.data.map((c) => [String(c._id), c]));
      const cur = byId.get(String(currentOffering._id));
      const past = byId.get(String(pastOffering._id));
      expect(cur.termName).toBe("Calendar Current Term");
      expect(cur.isCurrentTerm).toBe(true);
      expect(past.termName).toBe("Calendar Past Term");
      expect(past.isCurrentTerm).toBe(false);
      // existing shape is untouched: term is still the plain id
      expect(String(cur.term)).toMatch(/^[a-f0-9]{24}$/);
      expect(cur.code).toBe("CAL101");
    });

    test("the teacher's list carries the same flags", async () => {
      const res = await request(app).get("/api/courses").set(teacher.auth);
      const flags = Object.fromEntries(res.body.data.map((c) => [c.code, c.isCurrentTerm]));
      expect(flags).toEqual({ CAL101: true, CAL099: false });
    });
  });

  describe("announcements", () => {
    let announcementId;

    test("a student cannot post an announcement", async () => {
      const res = await request(app)
        .post(`/api/courses/${currentOffering._id}/announcements`)
        .set(student.auth)
        .send({ title: "Hi", message: "Not allowed" });
      expect(res.status).toBe(403);
    });

    test("a teacher who doesn't teach the course cannot post", async () => {
      const res = await request(app)
        .post(`/api/courses/${currentOffering._id}/announcements`)
        .set(otherTeacher.auth)
        .send({ title: "Hi", message: "Not my course" });
      expect(res.status).toBe(403);
    });

    test("title and message are required", async () => {
      const res = await request(app)
        .post(`/api/courses/${currentOffering._id}/announcements`)
        .set(teacher.auth)
        .send({ title: "", message: "" });
      expect(res.status).toBe(400);
    });

    test("the owning teacher posts, and every enrolled student is notified once", async () => {
      const res = await request(app)
        .post(`/api/courses/${currentOffering._id}/announcements`)
        .set(teacher.auth)
        .send({ title: "Midterm moved", message: "The midterm is now on Thursday." });
      expect(res.status).toBe(201);
      expect(res.body.data.author.name).toBe(teacher.user.name);
      announcementId = res.body.data._id;

      const notes = await Notification.find({ type: "announcement_posted" });
      expect(notes.map((n) => String(n.user)).sort()).toEqual(
        [String(student.user._id), String(otherStudent.user._id)].sort()
      );
      expect(notes[0].title).toBe("CAL101: Midterm moved");
      expect(notes.some((n) => String(n.user) === String(outsider.user._id))).toBe(false);
    });

    test("enrolled students and the teacher can list; a non-enrolled student and another teacher get 403", async () => {
      const ok1 = await request(app).get(`/api/courses/${currentOffering._id}/announcements`).set(student.auth);
      expect(ok1.status).toBe(200);
      expect(ok1.body.data).toHaveLength(1);
      expect(ok1.body.data[0].title).toBe("Midterm moved");
      const ok2 = await request(app).get(`/api/courses/${currentOffering._id}/announcements`).set(teacher.auth);
      expect(ok2.status).toBe(200);

      const no1 = await request(app).get(`/api/courses/${currentOffering._id}/announcements`).set(outsider.auth);
      expect(no1.status).toBe(403);
      const no2 = await request(app).get(`/api/courses/${currentOffering._id}/announcements`).set(otherTeacher.auth);
      expect(no2.status).toBe(403);
      const no3 = await request(app).get(`/api/courses/${currentOffering._id}/announcements`);
      expect(no3.status).toBe(401);
    });

    test("only the owning teacher can delete", async () => {
      expect((await request(app).delete(`/api/announcements/${announcementId}`).set(student.auth)).status).toBe(403);
      expect((await request(app).delete(`/api/announcements/${announcementId}`).set(otherTeacher.auth)).status).toBe(403);
      const res = await request(app).delete(`/api/announcements/${announcementId}`).set(teacher.auth);
      expect(res.status).toBe(200);
      const list = await request(app).get(`/api/courses/${currentOffering._id}/announcements`).set(teacher.auth);
      expect(list.body.data).toHaveLength(0);
    });
  });

  describe("calendar", () => {
    test("a student sees only their own assignments, unpaid challans and current-term schedule", async () => {
      const res = await request(app).get("/api/calendar/upcoming").set(student.auth);
      expect(res.status).toBe(200);
      const { items, schedule, pendingGrading } = res.body.data;

      const titles = items.map((i) => i.title);
      expect(titles).toContain("Mine Due Soon");
      expect(titles).not.toContain("Not Mine"); // another offering, not enrolled
      expect(titles).not.toContain("Far Future"); // outside the 30-day window
      expect(titles).toContain("Fee challan CH-CAL-1");
      expect(titles).not.toContain("Fee challan CH-CAL-2"); // paid
      expect(titles).not.toContain("Fee challan CH-CAL-3"); // someone else's

      // past-term offering's weekly slot is excluded
      expect(schedule.map((s) => s.courseCode)).toEqual(["CAL101"]);
      expect(schedule[0]).toMatchObject({ dayOfWeek: 1, startTime: "09:00", endTime: "10:30", room: "B-12" });
      expect(pendingGrading).toBeNull();
      expect(items.find((i) => i.title === "Mine Due Soon").submitted).toBe(false);
    });

    test("a different student's feed doesn't include the first student's challan", async () => {
      const res = await request(app).get("/api/calendar/upcoming").set(otherStudent.auth);
      const titles = res.body.data.items.map((i) => i.title);
      expect(titles).toEqual(expect.arrayContaining(["Mine Due Soon", "Not Mine", "Fee challan CH-CAL-3"]));
      expect(titles).not.toContain("Fee challan CH-CAL-1");
      expect(res.body.data.schedule.map((s) => s.courseCode).sort()).toEqual(["CAL101", "CAL202"]);
    });

    test("a teacher sees only their own offerings' deadlines, schedule and grading counts", async () => {
      const res = await request(app).get("/api/calendar/upcoming").set(teacher.auth);
      expect(res.status).toBe(200);
      const { items, schedule, pendingGrading } = res.body.data;
      const titles = items.map((i) => i.title);
      expect(titles).toContain("Mine Due Soon");
      expect(titles).not.toContain("Not Mine");
      expect(items.some((i) => i.type === "fee_due")).toBe(false);
      expect(schedule.map((s) => s.courseCode)).toEqual(["CAL101"]);
      expect(items.find((i) => i.title === "Mine Due Soon").submittedCount).toBe(1);
      expect(pendingGrading.total).toBe(1);
      expect(pendingGrading.byCourse).toEqual([
        expect.objectContaining({ courseCode: "CAL101", quizAnswers: 0, assignmentSubmissions: 1, total: 1 }),
      ]);
    });

    test("other roles are rejected", async () => {
      const admin = await makeUser("admin");
      expect((await request(app).get("/api/calendar/upcoming").set(admin.auth)).status).toBe(403);
      expect((await request(app).get("/api/calendar/upcoming")).status).toBe(401);
    });
  });
});
