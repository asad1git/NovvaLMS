const crypto = require("crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../../server");
const User = require("../../models/User");
const { buildLimiter } = require("../../middleware/rateLimitMiddleware");
const { connectTestDB, disconnectTestDB, makeUser } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

/** Runs fn with the rate limiters switched back on (they're off under NODE_ENV=test). */
async function withLimitersOn(fn) {
  process.env.RATE_LIMIT_IN_TESTS = "true";
  try {
    await fn();
  } finally {
    delete process.env.RATE_LIMIT_IN_TESTS;
  }
}

describe("Rate limiting", () => {
  test("limiters are inert under NODE_ENV=test by default (the rest of the suite is never throttled)", async () => {
    for (let i = 0; i < 15; i += 1) {
      const res = await request(app).post("/api/auth/login").send({ email: "nobody@test.local", password: "wrong" });
      expect(res.status).toBe(401);
    }
  });

  test("login: the 11th failed attempt in the window is a 429 with the standard JSON shape", async () => {
    await makeUser("student", { email: "limited@test.local", password: "Correct#1" });
    await withLimitersOn(async () => {
      for (let i = 0; i < 10; i += 1) {
        const res = await request(app).post("/api/auth/login").send({ email: "limited@test.local", password: "wrong" });
        expect(res.status).toBe(401);
      }
      const blocked = await request(app).post("/api/auth/login").send({ email: "limited@test.local", password: "Correct#1" });
      expect(blocked.status).toBe(429);
      expect(blocked.body.success).toBe(false);
      expect(blocked.body.message).toEqual(expect.any(String));
      expect(blocked.headers["retry-after"]).toBeDefined();
    });
  });

  test("login: one account being locked does not lock other accounts on the same IP", async () => {
    await makeUser("student", { email: "typo@test.local", password: "Correct#1" });
    await makeUser("student", { email: "other@test.local", password: "Correct#2" });
    await withLimitersOn(async () => {
      for (let i = 0; i < 10; i += 1) {
        await request(app).post("/api/auth/login").send({ email: "typo@test.local", password: "wrong" });
      }
      const blocked = await request(app).post("/api/auth/login").send({ email: "typo@test.local", password: "Correct#1" });
      expect(blocked.status).toBe(429);
      const other = await request(app).post("/api/auth/login").send({ email: "other@test.local", password: "Correct#2" });
      expect(other.status).toBe(200);
    });
  });

  test("forgot-password is limited too (every request counts, since it always answers 200)", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    await withLimitersOn(async () => {
      for (let i = 0; i < 10; i += 1) {
        const res = await request(app).post("/api/auth/forgot-password").send({ email: "ghost@test.local" });
        expect(res.status).toBe(200);
      }
      const blocked = await request(app).post("/api/auth/forgot-password").send({ email: "ghost@test.local" });
      expect(blocked.status).toBe(429);
      expect(blocked.body.success).toBe(false);
    });
    log.mockRestore();
  });

  test("AI routes are limited per user: one teacher hitting the cap doesn't block another", async () => {
    const t1 = await makeUser("teacher");
    const t2 = await makeUser("teacher");
    const missing = new mongoose.Types.ObjectId();
    await withLimitersOn(async () => {
      for (let i = 0; i < 20; i += 1) {
        const res = await request(app).post(`/api/courses/${missing}/quizzes/generate`).set(t1.auth).send({});
        expect(res.status).toBe(404);
      }
      const blocked = await request(app).post(`/api/courses/${missing}/quizzes/generate`).set(t1.auth).send({});
      expect(blocked.status).toBe(429);
      expect(blocked.body.success).toBe(false);

      const other = await request(app).post(`/api/courses/${missing}/quizzes/generate`).set(t2.auth).send({});
      expect(other.status).toBe(404);
    });
  });

  test("buildLimiter factory honours custom limits and sends RateLimit headers", async () => {
    const mini = express();
    mini.get("/x", buildLimiter({ windowMs: 60000, limit: 2, message: "slow down", alwaysOn: true }), (req, res) =>
      res.json({ success: true })
    );
    expect((await request(mini).get("/x")).status).toBe(200);
    const second = await request(mini).get("/x");
    expect(second.status).toBe(200);
    expect(second.headers.ratelimit || second.headers["ratelimit-limit"]).toBeDefined();
    const third = await request(mini).get("/x");
    expect(third.status).toBe(429);
    expect(third.body).toEqual({ success: false, message: "slow down" });
  });
});

describe("Helmet security headers", () => {
  test("standard headers are present and X-Powered-By is gone", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  test("CORS to the SPA origin and cross-origin resource loading still work", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});

describe("Forced password change on first login", () => {
  let admin;
  beforeAll(async () => {
    admin = await makeUser("admin");
  });

  /** Creates an account through the real admin endpoint and captures the emailed temp password. */
  async function adminCreate(email, role = "student") {
    const lines = [];
    const log = jest.spyOn(console, "log").mockImplementation((...args) => lines.push(args.join(" ")));
    const res = await request(app).post("/api/users").set(admin.auth).send({ name: "Fresh User", email, role });
    log.mockRestore();
    const body = lines.find((l) => l.includes("Temporary Password"));
    const tempPassword = body.match(/Temporary Password:\s*(\S+)/)[1];
    return { res, tempPassword };
  }

  test("admin-created accounts have mustChangePassword set", async () => {
    const { res } = await adminCreate("fresh1@test.local");
    expect(res.status).toBe(201);
    expect(res.body.data.mustChangePassword).toBe(true);
    const stored = await User.findOne({ email: "fresh1@test.local" });
    expect(stored.mustChangePassword).toBe(true);
  });

  test("login and /me report the flag; changing the password clears it", async () => {
    const { tempPassword } = await adminCreate("fresh2@test.local", "teacher");

    const login = await request(app).post("/api/auth/login").send({ email: "fresh2@test.local", password: tempPassword });
    expect(login.status).toBe(200);
    expect(login.body.data.mustChangePassword).toBe(true);
    const auth = { Authorization: `Bearer ${login.body.data.token}` };

    const me = await request(app).get("/api/auth/me").set(auth);
    expect(me.body.data.mustChangePassword).toBe(true);

    // Re-using the temp password does not count as a change.
    const same = await request(app).put("/api/auth/me/password").set(auth).send({ currentPassword: tempPassword, newPassword: tempPassword });
    expect(same.status).toBe(400);

    const changed = await request(app)
      .put("/api/auth/me/password")
      .set(auth)
      .send({ currentPassword: tempPassword, newPassword: "MyOwn#Pass1" });
    expect(changed.status).toBe(200);
    expect(changed.body.data.mustChangePassword).toBe(false);

    const meAfter = await request(app).get("/api/auth/me").set(auth);
    expect(meAfter.body.data.mustChangePassword).toBe(false);
    const loginAfter = await request(app).post("/api/auth/login").send({ email: "fresh2@test.local", password: "MyOwn#Pass1" });
    expect(loginAfter.body.data.mustChangePassword).toBe(false);
  });

  test("completing a password reset also clears the flag", async () => {
    await adminCreate("fresh3@test.local");
    const rawToken = crypto.randomBytes(32).toString("hex");
    await User.updateOne(
      { email: "fresh3@test.local" },
      {
        passwordResetTokenHash: crypto.createHash("sha256").update(rawToken).digest("hex"),
        passwordResetExpires: new Date(Date.now() + 60000),
      }
    );
    const res = await request(app).post("/api/auth/reset-password").send({ token: rawToken, newPassword: "Reset#Pass1" });
    expect(res.status).toBe(200);
    expect((await User.findOne({ email: "fresh3@test.local" })).mustChangePassword).toBe(false);
  });

  test("accounts not provisioned by an admin (seed/bootstrap) default to false", async () => {
    await makeUser("student", { email: "seeded@test.local", password: "Seeded#1" });
    const login = await request(app).post("/api/auth/login").send({ email: "seeded@test.local", password: "Seeded#1" });
    expect(login.body.data.mustChangePassword).toBe(false);
  });
});
