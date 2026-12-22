const request = require("supertest");
const app = require("../../server");
const { connectTestDB, disconnectTestDB, makeUser, makeOpenTerm } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/**
 * Sprint 3 integration: Course module ⇄ Enrollment (CSV) ⇄ Material upload
 * ⇄ file validation ⇄ access control (US-03, US-04).
 */
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");

describe("Courses, CSV enrollment and lecture upload (US-03, US-04)", () => {
  let admin, teacher, otherTeacher, student, outsider, term, offeringId;
  const uploaded = [];

  beforeAll(async () => {
    admin = await makeUser("admin");
    teacher = await makeUser("teacher");
    otherTeacher = await makeUser("teacher");
    student = await makeUser("student", { email: "csv.student@test.local" });
    outsider = await makeUser("student", { email: "not.enrolled@test.local" });
    term = await makeOpenTerm();
  });

  afterAll(async () => {
    for (const id of uploaded) await request(app).delete(`/api/materials/${id}`).set(teacher.auth);
  });

  test("Admin creates a course; a duplicate code is rejected", async () => {
    const res = await request(app).post("/api/courses").set(admin.auth).send({ title: "Data Structures", code: "CS201" });
    expect(res.status).toBe(201);
    const dup = await request(app).post("/api/courses").set(admin.auth).send({ title: "Another", code: "CS201" });
    expect(dup.status).toBe(400);

    const off = await request(app).post("/api/offerings").set(admin.auth)
      .send({ courseId: res.body.data._id, termId: term._id, teacherId: teacher.user._id, sectionLabel: "A" });
    expect(off.status).toBe(201);
    offeringId = off.body.data._id;
  });

  test("Teachers and Students cannot create courses", async () => {
    const body = { title: "X", code: "X1" };
    expect((await request(app).post("/api/courses").set(teacher.auth).send(body)).status).toBe(403);
    expect((await request(app).post("/api/courses").set(student.auth).send(body)).status).toBe(403);
  });

  test("CSV upload enrolls existing students once and reports unknown emails", async () => {
    const csv = "email\ncsv.student@test.local\nnobody@test.local\n";
    const res = await request(app).post(`/api/courses/${offeringId}/enroll/csv`).set(admin.auth)
      .attach("file", Buffer.from(csv), "students.csv");
    expect(res.status).toBe(200);
    expect(res.body.data.enrolled).toEqual(["csv.student@test.local"]);
    expect(res.body.data.notFound).toEqual(["nobody@test.local"]);

    const again = await request(app).post(`/api/courses/${offeringId}/enroll/csv`).set(admin.auth)
      .attach("file", Buffer.from(csv), "students.csv");
    expect(again.body.data.skipped).toEqual(["csv.student@test.local"]);
    expect(again.body.data.enrolled).toEqual([]);
  });

  test("a Teacher cannot run CSV enrollment", async () => {
    const res = await request(app).post(`/api/courses/${offeringId}/enroll/csv`).set(teacher.auth)
      .attach("file", Buffer.from("email\na@b.c\n"), "students.csv");
    expect(res.status).toBe(403);
  });

  test("the course's Teacher uploads a PDF lecture", async () => {
    const res = await request(app).post(`/api/courses/${offeringId}/materials`).set(teacher.auth)
      .field("title", "Week 1 Notes").attach("file", PDF, "week1.pdf");
    expect(res.status).toBe(201);
    expect(res.body.data.fileType).toBe("pdf");
    uploaded.push(res.body.data._id);
  });

  test("a file whose content does not match its extension is rejected", async () => {
    const res = await request(app).post(`/api/courses/${offeringId}/materials`).set(teacher.auth)
      .field("title", "Fake").attach("file", Buffer.from("just plain text"), "fake.pdf");
    expect(res.status).toBe(400);
  });

  test("a file larger than 20 MB is rejected", async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(21 * 1024 * 1024)]);
    const res = await request(app).post(`/api/courses/${offeringId}/materials`).set(teacher.auth)
      .field("title", "Too big").attach("file", big, "big.pdf");
    expect(res.status).toBe(400);
  });

  test("a Teacher of another course cannot upload to this course", async () => {
    const res = await request(app).post(`/api/courses/${offeringId}/materials`).set(otherTeacher.auth)
      .field("title", "Intruder").attach("file", PDF, "x.pdf");
    expect(res.status).toBe(403);
  });

  test("an enrolled Student can list and download the material", async () => {
    const list = await request(app).get(`/api/courses/${offeringId}/materials`).set(student.auth);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    const dl = await request(app).get(`/api/materials/${list.body.data[0]._id}/download`).set(student.auth);
    expect(dl.status).toBe(200);
  });

  test("a non-enrolled Student gets 403 and a request without a token gets 401", async () => {
    expect((await request(app).get(`/api/courses/${offeringId}/materials`).set(outsider.auth)).status).toBe(403);
    expect((await request(app).get(`/api/courses/${offeringId}/materials`)).status).toBe(401);
  });
});
