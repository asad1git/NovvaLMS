const mongoose = require("mongoose");
const generateToken = require("../utils/generateToken");
const User = require("../models/User");
const Term = require("../models/Term");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");

async function connectTestDB() {
  const uri = process.env.MONGODB_URI_TEST;
  // Hard guard: the suite wipes every collection, so it must never be
  // pointed at a real database by accident.
  if (!/test/i.test(uri)) {
    throw new Error(`Refusing to run tests against a non-test database: ${uri}`);
  }
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await clearDB();
  // Unique indexes (email, enrollment pair, attempt pair...) are part of the
  // behaviour under test, so make sure they exist before any test runs.
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}

async function clearDB() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

async function disconnectTestDB() {
  await mongoose.connection.close();
}

let counter = 0;
async function makeUser(role, overrides = {}) {
  counter += 1;
  const user = new User({
    name: overrides.name || `${role} user ${counter}`,
    email: overrides.email || `${role}${counter}-${Date.now()}@test.local`,
    role,
    ...overrides,
  });
  await user.setPassword(overrides.password || "Passw0rd!");
  await user.save();
  return { user, token: generateToken(user), auth: { Authorization: `Bearer ${generateToken(user)}` } };
}

/** A term whose registration window is open right now. */
async function makeOpenTerm(name = `Term ${++counter}`) {
  const now = Date.now();
  return Term.create({
    name,
    startDate: new Date(now + 7 * 864e5),
    endDate: new Date(now + 120 * 864e5),
    registrationOpensAt: new Date(now - 864e5),
    registrationClosesAt: new Date(now + 864e5),
    isActive: true,
  });
}

async function makeCourse(overrides = {}) {
  counter += 1;
  return Course.create({ title: `Course ${counter}`, code: `C${counter}`, creditHours: 3, ...overrides });
}

async function makeOffering({ course, term, teacher, ...rest }) {
  return CourseOffering.create({ course: course._id, term: term._id, teacher: teacher._id, capacity: 30, ...rest });
}

async function enroll(student, offering) {
  await CourseOffering.updateOne({ _id: offering._id }, { $inc: { enrolledCount: 1 } });
  return Enrollment.create({ student: student._id, courseOffering: offering._id });
}

/** Lets fire-and-forget background work (AI draft grading, emails) settle. */
const settle = () => new Promise((r) => setTimeout(r, 300));

module.exports = {
  connectTestDB,
  clearDB,
  disconnectTestDB,
  makeUser,
  makeOpenTerm,
  makeCourse,
  makeOffering,
  enroll,
  settle,
};
