const request = require("supertest");
const app = require("../../server");
const User = require("../../models/User");
const { connectTestDB, disconnectTestDB, makeUser } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

describe("Auth module (US-01, US-02) — Auth ⇄ User model ⇄ JWT", () => {
  let admin;
  beforeAll(async () => {
    admin = await makeUser("admin");
    await makeUser("student", { email: "login.student@test.local", password: "Correct#1" });
    await makeUser("teacher", { email: "disabled@test.local", password: "Correct#1", isActive: false });
  });

  test("valid credentials return a JWT and the role used for dashboard redirect", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "LOGIN.student@test.local", password: "Correct#1" });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("student");
    expect(res.body.data.token).toEqual(expect.any(String));
  });

  test("wrong password and unknown email return the SAME generic 401 (no account enumeration)", async () => {
    const wrongPw = await request(app).post("/api/auth/login").send({ email: "login.student@test.local", password: "nope" });
    const noUser = await request(app).post("/api/auth/login").send({ email: "ghost@test.local", password: "nope" });
    expect(wrongPw.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPw.body.message).toBe(noUser.body.message);
  });

  test("a disabled account cannot log in", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "disabled@test.local", password: "Correct#1" });
    expect(res.status).toBe(403);
  });

  test("missing fields → 400", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "x@test.local" });
    expect(res.status).toBe(400);
  });

  test("GET /me requires a token; a forged token is rejected", async () => {
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
    const forged = await request(app).get("/api/auth/me").set("Authorization", "Bearer not.a.real.token");
    expect(forged.status).toBe(401);
  });

  test("GET /me returns the profile without the password hash", async () => {
    const res = await request(app).get("/api/auth/me").set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("admin");
    expect(res.body.data.passwordHash).toBeUndefined();
  });

  test("admin creates an account: password is hashed (bcrypt), never returned", async () => {
    const res = await request(app)
      .post("/api/users")
      .set(admin.auth)
      .send({ name: "New Teacher", email: "new.teacher@test.local", role: "teacher" });
    expect(res.status).toBe(201);
    expect(res.body.data.passwordHash).toBeUndefined();
    const stored = await User.findOne({ email: "new.teacher@test.local" }).select("+passwordHash");
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$10\$/); // bcrypt, 10 salt rounds
  });

  test("duplicate email and invalid role are rejected with 400", async () => {
    const dup = await request(app).post("/api/users").set(admin.auth).send({ name: "X", email: "new.teacher@test.local", role: "teacher" });
    const badRole = await request(app).post("/api/users").set(admin.auth).send({ name: "X", email: "y@test.local", role: "superuser" });
    expect(dup.status).toBe(400);
    expect(badRole.status).toBe(400);
  });

  test("change password: wrong current password is a 400 (not 401, which would force logout)", async () => {
    const u = await makeUser("student", { password: "Old#Pass1" });
    const bad = await request(app).put("/api/auth/me/password").set(u.auth).send({ currentPassword: "wrong", newPassword: "New#Pass12" });
    expect(bad.status).toBe(400);
    const ok = await request(app).put("/api/auth/me/password").set(u.auth).send({ currentPassword: "Old#Pass1", newPassword: "New#Pass12" });
    expect(ok.status).toBe(200);
    const login = await request(app).post("/api/auth/login").send({ email: u.user.email, password: "New#Pass12" });
    expect(login.status).toBe(200);
  });

  test("forgot-password gives the same response whether or not the email exists", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const known = await request(app).post("/api/auth/forgot-password").send({ email: "login.student@test.local" });
    const unknown = await request(app).post("/api/auth/forgot-password").send({ email: "ghost@test.local" });
    log.mockRestore();
    expect(known.status).toBe(unknown.status);
    expect(known.body.message).toBe(unknown.body.message);
  });

  test("an invalid reset token is rejected", async () => {
    const res = await request(app).post("/api/auth/reset-password").send({ token: "deadbeef", newPassword: "Whatever#123" });
    expect(res.status).toBe(400);
  });
});
