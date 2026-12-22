/**
 * Sprint 1–2 authentication core, tested in isolation (no database):
 * User model password methods, JWT issuing, and the protect → authorize
 * middleware chain that guards every protected route.
 */
const jwt = require("jsonwebtoken");
const User = require("../../models/User");
const generateToken = require("../../utils/generateToken");
const { protect } = require("../../middleware/authMiddleware");
const { authorize } = require("../../middleware/rbacMiddleware");

function mockRes() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; } };
}

// express-async-handler forwards a thrown error to next(err)
async function runProtect(headers) {
  const req = { headers };
  const res = mockRes();
  const next = jest.fn();
  await protect(req, res, next);
  return { req, res, next };
}

describe("User model — password handling (US-01)", () => {
  test("setPassword stores a bcrypt hash with 10 salt rounds, never the plain text", async () => {
    const u = new User({ name: "A", email: "a@test.local", role: "student" });
    await u.setPassword("Secret#123");
    expect(u.passwordHash).not.toBe("Secret#123");
    expect(u.passwordHash).toMatch(/^\$2[aby]\$10\$/);
  });

  test("comparePassword accepts the right password and rejects a wrong one", async () => {
    const u = new User({ name: "A", email: "a@test.local", role: "student" });
    await u.setPassword("Secret#123");
    expect(await u.comparePassword("Secret#123")).toBe(true);
    expect(await u.comparePassword("secret#123")).toBe(false);
  });

  test("toJSON never exposes the password hash", async () => {
    const u = new User({ name: "A", email: "a@test.local", role: "teacher" });
    await u.setPassword("Secret#123");
    expect(JSON.parse(JSON.stringify(u)).passwordHash).toBeUndefined();
  });

  test("role is restricted to the defined roles", () => {
    const u = new User({ name: "A", email: "a@test.local", role: "superuser" });
    expect(u.validateSync().errors.role).toBeDefined();
  });

  test("email must be a valid address and is stored lowercase", () => {
    const bad = new User({ name: "A", email: "not-an-email", role: "student" });
    expect(bad.validateSync().errors.email).toBeDefined();
    const ok = new User({ name: "A", email: "Mixed@Test.Local", role: "student" });
    expect(ok.email).toBe("mixed@test.local");
  });
});

describe("generateToken — JWT (US-02)", () => {
  test("token is signed, carries id + role only, and expires", () => {
    const token = generateToken({ _id: "64b000000000000000000001", role: "teacher" });
    const p = jwt.verify(token, process.env.JWT_SECRET);
    expect(p.id).toBe("64b000000000000000000001");
    expect(p.role).toBe("teacher");
    expect(p.exp).toBeGreaterThan(p.iat);
  });

  test("a token signed with another secret is rejected", () => {
    const forged = jwt.sign({ id: "x", role: "admin" }, "attacker-secret");
    expect(() => jwt.verify(forged, process.env.JWT_SECRET)).toThrow();
  });
});

describe("protect middleware — JWT verification", () => {
  afterEach(() => jest.restoreAllMocks());

  test("missing Authorization header → 401", async () => {
    const { res, next } = await runProtect({});
    expect(res.statusCode).toBe(401);
    expect(next.mock.calls[0][0]).toBeInstanceOf(Error);
  });

  test("malformed / tampered token → 401", async () => {
    const { res, next } = await runProtect({ authorization: "Bearer not.a.token" });
    expect(res.statusCode).toBe(401);
    expect(next.mock.calls[0][0].message).toMatch(/Invalid token/);
  });

  test("expired token → 401 with a session-expired message", async () => {
    const expired = jwt.sign({ id: "64b000000000000000000001", role: "student" }, process.env.JWT_SECRET, { expiresIn: -10 });
    const { res, next } = await runProtect({ authorization: `Bearer ${expired}` });
    expect(res.statusCode).toBe(401);
    expect(next.mock.calls[0][0].message).toMatch(/expired/);
  });

  test("valid token for an active user attaches req.user and continues", async () => {
    const user = { _id: "64b000000000000000000001", role: "student", isActive: true };
    jest.spyOn(User, "findById").mockResolvedValue(user);
    const { req, next } = await runProtect({ authorization: `Bearer ${generateToken(user)}` });
    expect(req.user).toBe(user);
    expect(next).toHaveBeenCalledWith();
  });

  test("valid token for a disabled account → 401", async () => {
    const user = { _id: "64b000000000000000000001", role: "student", isActive: false };
    jest.spyOn(User, "findById").mockResolvedValue(user);
    const { res, next } = await runProtect({ authorization: `Bearer ${generateToken(user)}` });
    expect(res.statusCode).toBe(401);
    expect(next.mock.calls[0][0]).toBeInstanceOf(Error);
  });
});

describe("authorize middleware — role-based access control", () => {
  const run = (roles, user) => {
    const res = mockRes();
    const next = jest.fn();
    let error = null;
    try {
      authorize(...roles)({ user }, res, next);
    } catch (e) {
      error = e;
    }
    return { res, next, error };
  };

  test("allowed role passes through", () => {
    const { next, error } = run(["admin"], { role: "admin" });
    expect(error).toBeNull();
    expect(next).toHaveBeenCalled();
  });

  test("a student can never pass an admin-only or teacher-only guard → 403", () => {
    for (const roles of [["admin"], ["teacher"], ["admin", "teacher"]]) {
      const { res, next, error } = run(roles, { role: "student" });
      expect(res.statusCode).toBe(403);
      expect(error).toBeInstanceOf(Error);
      expect(next).not.toHaveBeenCalled();
    }
  });

  test("a teacher cannot pass an admin-only guard → 403", () => {
    expect(run(["admin"], { role: "teacher" }).res.statusCode).toBe(403);
  });

  test("no authenticated user → 401", () => {
    expect(run(["admin"], undefined).res.statusCode).toBe(401);
  });
});
