const request = require("supertest");
const app = require("../../server");
const CourseOffering = require("../../models/CourseOffering");
const Grade = require("../../models/Grade");
const {
  connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering,
} = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

const day = 864e5;

describe("Term → Offering → Self-registration integration", () => {
  let admin, teacher, teacher2;

  beforeAll(async () => {
    [admin, teacher, teacher2] = await Promise.all([makeUser("admin"), makeUser("teacher"), makeUser("teacher")]);
  });

  test("admin-created term persists its registration window (regression: field was silently dropped)", async () => {
    const opens = new Date(Date.now() - day).toISOString();
    const closes = new Date(Date.now() + day).toISOString();
    const res = await request(app).post("/api/terms").set(admin.auth).send({
      name: "Spring 2027", startDate: "2027-02-01", endDate: "2027-06-01",
      registrationOpensAt: opens, registrationClosesAt: closes, isActive: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.registrationOpensAt).toBe(opens);
    expect(res.body.data.registrationClosesAt).toBe(closes);
  });

  test("a student can register in an admin-created term end-to-end", async () => {
    const student = await makeUser("student");
    const termRes = await request(app).post("/api/terms").set(admin.auth).send({
      name: "Summer 2027", startDate: "2027-07-01", endDate: "2027-08-30",
      registrationOpensAt: new Date(Date.now() - day), registrationClosesAt: new Date(Date.now() + day),
    });
    const course = await makeCourse();
    const off = await request(app).post("/api/offerings").set(admin.auth)
      .send({ courseId: course._id, termId: termRes.body.data._id, teacherId: teacher.user._id, capacity: 5 });
    expect(off.status).toBe(201);
    const reg = await request(app).post(`/api/registration/offerings/${off.body.data._id}`).set(student.auth);
    expect(reg.status).toBe(201);
  });

  test("registration is refused when the window is closed", async () => {
    const student = await makeUser("student");
    const termRes = await request(app).post("/api/terms").set(admin.auth).send({
      name: "Closed Term", startDate: "2027-09-01", endDate: "2027-12-30",
      registrationOpensAt: new Date(Date.now() - 10 * day), registrationClosesAt: new Date(Date.now() - 5 * day),
    });
    const off = await makeOffering({ course: await makeCourse(), term: termRes.body.data, teacher: teacher.user });
    const reg = await request(app).post(`/api/registration/offerings/${off._id}`).set(student.auth);
    expect(reg.status).toBe(400);
    expect(reg.body.message).toMatch(/not open/);
  });

  describe("within an open term", () => {
    let term, prereqCourse, advancedCourse, prereqOffering;

    beforeAll(async () => {
      term = await makeOpenTerm("Fall Test");
      prereqCourse = await makeCourse({ code: "CS201", title: "Data Structures" });
      advancedCourse = await makeCourse({ code: "CS401", title: "Algorithms", prerequisites: [prereqCourse._id] });
      prereqOffering = await makeOffering({ course: prereqCourse, term, teacher: teacher.user });
    });

    test("missing prerequisite blocks registration (server-side, not just UI)", async () => {
      const s = await makeUser("student");
      const off = await makeOffering({ course: advancedCourse, term, teacher: teacher2.user, sectionLabel: "P1" });
      const listing = await request(app).get("/api/registration/offerings").set(s.auth).query({ termId: String(term._id) });
      expect(listing.body.data.offerings.find((o) => o._id === String(off._id)).unmetPrerequisites).toHaveLength(1);
      const reg = await request(app).post(`/api/registration/offerings/${off._id}`).set(s.auth);
      expect(reg.status).toBe(400);
      expect(reg.body.message).toMatch(/prerequisite/i);
    });

    test("a passing finalized grade in the prerequisite unlocks registration; an F does not", async () => {
      const passed = await makeUser("student");
      const failed = await makeUser("student");
      const mk = (s, letter, pts) => Grade.create({
        student: s.user._id, courseOffering: prereqOffering._id, finalLetter: letter, finalPoints: pts,
        finalPercentage: letter === "F" ? 40 : 85, finalizedBy: teacher.user._id, finalizedAt: new Date(),
      });
      await mk(passed, "B", 3.0);
      await mk(failed, "F", 0);
      const off = await makeOffering({ course: advancedCourse, term, teacher: teacher2.user, sectionLabel: "P2" });
      expect((await request(app).post(`/api/registration/offerings/${off._id}`).set(passed.auth)).status).toBe(201);
      expect((await request(app).post(`/api/registration/offerings/${off._id}`).set(failed.auth)).status).toBe(400);
    });

    test("seat capacity: second student is refused when full, seat frees up on drop", async () => {
      const [s1, s2] = await Promise.all([makeUser("student"), makeUser("student")]);
      const off = await makeOffering({ course: await makeCourse(), term, teacher: teacher2.user, capacity: 1 });
      expect((await request(app).post(`/api/registration/offerings/${off._id}`).set(s1.auth)).status).toBe(201);
      const full = await request(app).post(`/api/registration/offerings/${off._id}`).set(s2.auth);
      expect(full.status).toBe(400);
      expect(full.body.message).toMatch(/full/);
      expect((await request(app).delete(`/api/registration/offerings/${off._id}`).set(s1.auth)).status).toBe(200);
      expect((await request(app).post(`/api/registration/offerings/${off._id}`).set(s2.auth)).status).toBe(201);
      expect((await CourseOffering.findById(off._id)).enrolledCount).toBe(1);
    });

    test("concurrent registrations never oversell a seat (atomic reservation)", async () => {
      const students = await Promise.all(Array.from({ length: 8 }, () => makeUser("student")));
      const off = await makeOffering({ course: await makeCourse(), term, teacher: teacher2.user, capacity: 3 });
      const results = await Promise.all(
        students.map((s) => request(app).post(`/api/registration/offerings/${off._id}`).set(s.auth))
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect((await CourseOffering.findById(off._id)).enrolledCount).toBe(3);
    });

    test("registering twice is refused and does not leak a seat", async () => {
      const s = await makeUser("student");
      const off = await makeOffering({ course: await makeCourse(), term, teacher: teacher2.user, capacity: 5 });
      await request(app).post(`/api/registration/offerings/${off._id}`).set(s.auth);
      const again = await request(app).post(`/api/registration/offerings/${off._id}`).set(s.auth);
      expect(again.status).toBe(400);
      expect((await CourseOffering.findById(off._id)).enrolledCount).toBe(1);
    });

    test("student timetable clash is blocked", async () => {
      const s = await makeUser("student");
      const t3 = await makeUser("teacher");
      const a = await makeOffering({ course: await makeCourse(), term, teacher: t3.user, schedule: [{ dayOfWeek: 1, startTime: "09:00", endTime: "10:30" }] });
      const b = await makeOffering({ course: await makeCourse(), term, teacher: teacher2.user, schedule: [{ dayOfWeek: 1, startTime: "10:00", endTime: "11:00" }] });
      expect((await request(app).post(`/api/registration/offerings/${a._id}`).set(s.auth)).status).toBe(201);
      const clash = await request(app).post(`/api/registration/offerings/${b._id}`).set(s.auth);
      expect(clash.status).toBe(400);
      expect(clash.body.message).toMatch(/Schedule conflict/);
    });
  });

  describe("teacher double-booking on offering creation", () => {
    let term, t;
    beforeAll(async () => {
      term = await makeOpenTerm("Booking Term");
      t = await makeUser("teacher");
      const c = await makeCourse();
      await request(app).post("/api/offerings").set(admin.auth).send({
        courseId: c._id, termId: term._id, teacherId: t.user._id,
        schedule: [{ dayOfWeek: 2, startTime: "10:00", endTime: "10:30" }],
      });
    });

    test("an overlapping slot for the same teacher is rejected", async () => {
      const res = await request(app).post("/api/offerings").set(admin.auth).send({
        courseId: (await makeCourse())._id, termId: term._id, teacherId: t.user._id,
        schedule: [{ dayOfWeek: 2, startTime: "10:15", endTime: "11:00" }],
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/already teaching/);
    });

    test("a back-to-back slot is accepted", async () => {
      const res = await request(app).post("/api/offerings").set(admin.auth).send({
        courseId: (await makeCourse())._id, termId: term._id, teacherId: t.user._id,
        schedule: [{ dayOfWeek: 2, startTime: "10:30", endTime: "11:30" }],
      });
      expect(res.status).toBe(201);
    });
  });
});
