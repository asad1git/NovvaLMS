const asyncHandler = require("express-async-handler");
const { parse } = require("csv-parse/sync");
const User = require("../models/User");
const Program = require("../models/Program");
const { provisionUser, sendCredentialEmail } = require("../utils/provisionAccount");

// Roles an admin may bulk-create. "admin" is deliberately absent: a CSV is
// a much easier thing to slip a row into than the single create form, so
// admin accounts can only ever be made one at a time, on purpose.
const BULK_ROLES = ["student", "teacher", "parent", "advisor", "registrar", "hod"];
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const MAX_ROWS = 1000;

/**
 * POST /api/users/bulk — Admin creates many accounts from one CSV
 * (multipart, field name "file"). Columns: name, email, role, and an
 * optional program (a Program code, students only).
 *
 * Every row is validated on its own: a duplicate email or a bad role skips
 * THAT row with a reason, never the whole file — the same tolerant shape as
 * courseController.bulkEnrollFromCSV. Each created account gets a random
 * temporary password and a credential email, exactly like the single
 * authController.createUser flow.
 *
 * Response: { created: <count>, createdUsers: [{row, name, email, role}],
 *             skipped: [{row, email, reason}] }
 * where `row` is the 1-based spreadsheet line (the header is line 1).
 */
const bulkCreateUsers = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error("A CSV file is required (field name: file)");
  }

  let rows;
  try {
    rows = parse(req.file.buffer.toString("utf-8"), {
      columns: (header) => header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
    });
  } catch (err) {
    res.status(400);
    throw new Error(`Could not parse CSV file: ${err.message}`);
  }

  if (rows.length === 0) {
    res.status(400);
    throw new Error("The CSV file has no data rows");
  }
  if (rows.length > MAX_ROWS) {
    res.status(400);
    throw new Error(`Too many rows (max ${MAX_ROWS} per file)`);
  }
  const first = rows[0];
  if (!("name" in first) || !("email" in first) || !("role" in first)) {
    res.status(400);
    throw new Error("CSV header must include: name, email, role (program is optional)");
  }

  // One lookup for every program code the file mentions, not one per row.
  const programs = await Program.find({}, "code");
  const programByCode = new Map(programs.map((p) => [p.code.toUpperCase(), p._id]));

  const createdUsers = [];
  const skipped = [];
  const seenInFile = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    const row = i + 2; // header is spreadsheet line 1
    const name = (rows[i].name || "").trim();
    const email = (rows[i].email || "").trim().toLowerCase();
    const role = (rows[i].role || "").trim().toLowerCase();
    const programCode = (rows[i].program || "").trim().toUpperCase();
    const skip = (reason) => skipped.push({ row, email, reason });

    if (!name || !email || !role) {
      skip("Missing name, email, or role");
      continue;
    }
    if (name.length > 100) {
      skip("Name cannot exceed 100 characters");
      continue;
    }
    if (!EMAIL_RE.test(email)) {
      skip("Invalid email address");
      continue;
    }
    if (role === "admin") {
      skip("Admin accounts cannot be created via CSV");
      continue;
    }
    if (!BULK_ROLES.includes(role)) {
      skip(`Invalid role "${role}" (allowed: ${BULK_ROLES.join(", ")})`);
      continue;
    }
    if (seenInFile.has(email)) {
      skip("Duplicate email earlier in this file");
      continue;
    }
    seenInFile.add(email);

    let program = null;
    if (programCode) {
      if (role !== "student") {
        skip("Program can only be set for students");
        continue;
      }
      program = programByCode.get(programCode);
      if (!program) {
        skip(`Unknown program code "${programCode}"`);
        continue;
      }
    }

    if (await User.exists({ email })) {
      skip("Email already registered");
      continue;
    }

    let user;
    let tempPassword;
    try {
      // Same helper as the single createUser flow: temp password, bcrypt hash,
      // mustChangePassword: true (forced change on first login).
      ({ user, tempPassword } = await provisionUser({ name, email, role, program }));
    } catch (err) {
      // Lost a race with a concurrent create of the same email.
      if (err.code === 11000) {
        skip("Email already registered");
        continue;
      }
      throw err;
    }

    try {
      await sendCredentialEmail(user, tempPassword);
    } catch (err) {
      // The account exists either way; one bad mailbox must not abort the
      // rest of the import. The admin can trigger forgot-password for it.
      console.error(`Credential email failed for ${user.email}: ${err.message}`);
    }

    createdUsers.push({ row, name: user.name, email: user.email, role: user.role });
  }

  res.status(200).json({ success: true, data: { created: createdUsers.length, createdUsers, skipped } });
});

module.exports = { bulkCreateUsers, BULK_ROLES };
