const request = require("supertest");
const app = require("../../server");
const User = require("../../models/User");
const Program = require("../../models/Program");
const { connectTestDB, disconnectTestDB, makeUser } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

const csv = (lines) => Buffer.from(lines.join("\n"), "utf-8");
const upload = (auth, buf, filename = "users.csv") =>
  request(app).post("/api/users/bulk").set(auth).attach("file", buf, filename);

describe("Bulk user creation from CSV — POST /api/users/bulk", () => {
  let admin;
  let program;
  beforeAll(async () => {
    admin = await makeUser("admin");
    await makeUser("teacher", { email: "existing@test.local" });
    program = await Program.create({ name: "BS Computer Science", code: "BSCS", totalCreditHoursRequired: 130 });
  });

  test("creates valid rows, skips duplicates / bad roles / admin, with per-row reasons", async () => {
    const res = await upload(
      admin.auth,
      csv([
        "Name,Email,Role,Program",
        "Bulk Student,bulk.student@test.local,student,bscs",
        "Bulk Teacher,Bulk.Teacher@test.local,teacher,",
        "Bulk Registrar,bulk.registrar@test.local,registrar,",
        "Existing Person,existing@test.local,student,",
        "Wrong Role,wrong.role@test.local,janitor,",
        "Sneaky Admin,sneaky.admin@test.local,admin,",
        "No Email,,student,",
        "Again,bulk.student@test.local,student,",
        "Bad Program,bad.program@test.local,student,NOPE",
      ])
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.created).toBe(3);
    expect(res.body.data.createdUsers.map((u) => u.email)).toEqual([
      "bulk.student@test.local",
      "bulk.teacher@test.local",
      "bulk.registrar@test.local",
    ]);

    const byRow = Object.fromEntries(res.body.data.skipped.map((s) => [s.row, s]));
    expect(res.body.data.skipped).toHaveLength(6);
    expect(byRow[5]).toMatchObject({ email: "existing@test.local", reason: "Email already registered" });
    expect(byRow[6].reason).toMatch(/Invalid role/);
    expect(byRow[7]).toMatchObject({ email: "sneaky.admin@test.local", reason: expect.stringMatching(/Admin accounts cannot/) });
    expect(byRow[8].reason).toMatch(/Missing/);
    expect(byRow[9].reason).toMatch(/Duplicate email/);
    expect(byRow[10].reason).toMatch(/Unknown program code/);

    // Accounts really exist, hashed, with the program resolved by code.
    const student = await User.findOne({ email: "bulk.student@test.local" }).select("+passwordHash");
    expect(student.role).toBe("student");
    expect(String(student.program)).toBe(String(program._id));
    expect(student.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    // Same as the single create flow: forced password change on first login.
    expect(student.mustChangePassword).toBe(true);

    // Nothing was created for skipped rows — admin row above all.
    expect(await User.exists({ email: "sneaky.admin@test.local" })).toBeNull();
    expect(await User.exists({ email: "wrong.role@test.local" })).toBeNull();
    expect(await User.countDocuments({ email: "existing@test.local" })).toBe(1);
  });

  test("a non-admin token is rejected with 403 and creates nothing", async () => {
    const registrar = await makeUser("registrar");
    const teacher = await makeUser("teacher");
    const buf = csv(["name,email,role", "Blocked,blocked@test.local,student"]);
    expect((await upload(registrar.auth, buf)).status).toBe(403);
    expect((await upload(teacher.auth, buf)).status).toBe(403);
    expect(await User.exists({ email: "blocked@test.local" })).toBeNull();
  });

  test("no token → 401; non-CSV file or missing header → 400", async () => {
    const buf = csv(["name,email,role", "X,x@test.local,student"]);
    expect((await request(app).post("/api/users/bulk").attach("file", buf, "u.csv")).status).toBe(401);
    expect((await upload(admin.auth, buf, "users.txt")).status).toBe(400);
    expect((await upload(admin.auth, csv(["fullname,mail", "X,x@test.local"]))).status).toBe(400);
    expect((await request(app).post("/api/users/bulk").set(admin.auth)).status).toBe(400);
  });
});
