const request = require("supertest");
const app = require("../../server");
const { connectTestDB, disconnectTestDB, makeUser } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/** Phase 2 test design TC-30: NoSQL injection attempted in the login email field. */
describe("TC-30 — NoSQL injection in login", () => {
  beforeAll(() => makeUser("admin", { email: "inject.admin@test.local", password: "Admin#123" }));

  test.each([
    [{ $gt: "" }, { $gt: "" }],
    [{ $ne: null }, "anything"],
    ["inject.admin@test.local", { $ne: null }],
  ])("operator payload email=%j password=%j is rejected with 400, never logs in", async (email, password) => {
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(400);
    expect(res.body.data).toBeUndefined();
  });
});

describe("TC-30 — operator payloads on password recovery", () => {
  test("forgot-password and reset-password reject non-string input with 400", async () => {
    const f = await request(app).post("/api/auth/forgot-password").send({ email: { $ne: null } });
    const r = await request(app).post("/api/auth/reset-password").send({ token: { $ne: null }, newPassword: "Whatever#123" });
    expect(f.status).toBe(400);
    expect(r.status).toBe(400);
  });
});
