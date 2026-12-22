const request = require("supertest");
const app = require("../../server");
const { connectTestDB, disconnectTestDB, makeUser } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/**
 * Sprint 2 integration: Auth module ⇄ JWT middleware ⇄ RBAC ⇄ User management
 * routes, for the three system roles (Admin, Teacher, Student).
 */
describe("Login → token → role-protected user management (US-01, US-02)", () => {
  let admin, teacher, student;
  beforeAll(async () => {
    admin = await makeUser("admin", { email: "rbac.admin@test.local", password: "Admin#123" });
    teacher = await makeUser("teacher", { email: "rbac.teacher@test.local", password: "Teacher#123" });
    student = await makeUser("student", { email: "rbac.student@test.local", password: "Student#123" });
  });

  test.each([
    ["admin", "rbac.admin@test.local", "Admin#123"],
    ["teacher", "rbac.teacher@test.local", "Teacher#123"],
    ["student", "rbac.student@test.local", "Student#123"],
  ])("%s logs in and receives its own role for dashboard redirect", async (role, email, password) => {
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe(role);
  });

  test("the token returned by login is accepted on a protected route", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "rbac.student@test.local", password: "Student#123" });
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${login.body.data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe("rbac.student@test.local");
  });

  test("only the Admin can create accounts", async () => {
    const body = { name: "Someone", email: "someone@test.local", role: "student" };
    expect((await request(app).post("/api/users").set(student.auth).send(body)).status).toBe(403);
    expect((await request(app).post("/api/users").set(teacher.auth).send(body)).status).toBe(403);
    expect((await request(app).post("/api/users").send(body)).status).toBe(401);
    expect((await request(app).post("/api/users").set(admin.auth).send(body)).status).toBe(201);
  });

  test("a newly created account can log in only with the emailed temporary password, not a guess", async () => {
    const created = await request(app).post("/api/users").set(admin.auth)
      .send({ name: "New Student", email: "fresh.student@test.local", role: "student" });
    expect(created.status).toBe(201);
    const guess = await request(app).post("/api/auth/login").send({ email: "fresh.student@test.local", password: "password" });
    expect(guess.status).toBe(401);
  });

  test("Students and Teachers cannot list or edit accounts", async () => {
    expect((await request(app).get("/api/users").set(student.auth)).status).toBe(403);
    expect((await request(app).get("/api/users").set(teacher.auth)).status).toBe(403);
    expect((await request(app).put(`/api/users/${student.user._id}`).set(teacher.auth).send({ isActive: false })).status).toBe(403);
  });

  test("Admin can disable an account, which then cannot log in", async () => {
    const victim = await makeUser("student", { email: "to.disable@test.local", password: "Victim#123" });
    const res = await request(app).put(`/api/users/${victim.user._id}`).set(admin.auth).send({ isActive: false });
    expect(res.status).toBe(200);
    const login = await request(app).post("/api/auth/login").send({ email: "to.disable@test.local", password: "Victim#123" });
    expect(login.status).toBe(403);
  });
});
