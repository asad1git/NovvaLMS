const asyncHandler = require("express-async-handler");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const Quiz = require("../models/Quiz");
const Question = require("../models/Question");
const QuizAttempt = require("../models/QuizAttempt");
const Answer = require("../models/Answer");
const Assignment = require("../models/Assignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const AttendanceSession = require("../models/AttendanceSession");
const AttendanceRecord = require("../models/AttendanceRecord");
const Grade = require("../models/Grade");
const { assertCourseManager } = require("../utils/courseAccess");
const { resolveQuestion } = require("../utils/scoring");

const ATTENTION_THRESHOLD = 60; // same cut-off the student-side weak-topics callout uses
const PRESENT_STATUSES = ["present", "late"]; // matches attendanceController.js

const pct = (earned, possible) => (possible > 0 ? Math.round((earned / possible) * 1000) / 10 : null);

/** Loads the offering and enforces Admin-or-owning-Teacher, same as the Grades roster. */
async function loadManagedOffering(req, res) {
  const offering = await CourseOffering.findById(req.params.id)
    .populate("course", "title code")
    .populate("term", "name");
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);
  return offering;
}

/**
 * Loads everything class analytics and the gradebook export need for one
 * offering in a fixed number of queries (one per collection — never one per
 * student), then returns plain lookup maps. Everything downstream is pure
 * in-memory aggregation.
 */
async function loadOfferingData(offeringId) {
  const [enrollments, quizzes, assignments, sessions, grades] = await Promise.all([
    Enrollment.find({ courseOffering: offeringId }).populate("student", "name email"),
    Quiz.find({ courseOffering: offeringId }).select("title isPublished createdAt").sort({ createdAt: 1 }),
    Assignment.find({ courseOffering: offeringId }).select("title maxScore dueDate").sort({ dueDate: 1 }),
    AttendanceSession.find({ courseOffering: offeringId }).select("_id"),
    Grade.find({ courseOffering: offeringId }),
  ]);
  const quizIds = quizzes.map((q) => q._id);
  // Only currently-enrolled students count — a dropped student's old
  // attempts shouldn't skew the class figures or appear in the gradebook.
  const students = enrollments.filter((e) => e.student).map((e) => e.student);
  const studentIds = students.map((s) => s._id);

  const [questions, attempts, submissions, records] = await Promise.all([
    Question.find({ quiz: { $in: quizIds } }).select("+correctOptionIndex").sort({ order: 1 }),
    QuizAttempt.find({ quiz: { $in: quizIds }, student: { $in: studentIds }, submittedAt: { $ne: null } }),
    AssignmentSubmission.find({
      assignment: { $in: assignments.map((a) => a._id) },
      student: { $in: studentIds },
    }).select(
      "assignment student gradeStatus score"
    ),
    AttendanceRecord.find({ session: { $in: sessions.map((s) => s._id) }, student: { $in: studentIds } }).select("student status"),
  ]);
  const answers = await Answer.find({ attempt: { $in: attempts.map((a) => a._id) } }).select(
    "attempt question selectedOptionIndex gradeStatus score"
  );

  const questionsByQuiz = new Map();
  for (const q of questions) {
    const k = String(q.quiz);
    if (!questionsByQuiz.has(k)) questionsByQuiz.set(k, []);
    questionsByQuiz.get(k).push(q);
  }

  const answersByAttempt = new Map();
  for (const a of answers) {
    const k = String(a.attempt);
    if (!answersByAttempt.has(k)) answersByAttempt.set(k, new Map());
    answersByAttempt.get(k).set(String(a.question), a);
  }

  // attendance per student
  const attendanceByStudent = new Map();
  let totalPresent = 0;
  for (const r of records) {
    const k = String(r.student);
    const b = attendanceByStudent.get(k) || { present: 0, total: 0 };
    b.total += 1;
    if (PRESENT_STATUSES.includes(r.status)) {
      b.present += 1;
      totalPresent += 1;
    }
    attendanceByStudent.set(k, b);
  }

  return {
    students,
    quizzes,
    assignments,
    questionsByQuiz,
    attempts,
    answersByAttempt,
    submissions,
    grades,
    sessionCount: sessions.length,
    attendanceByStudent,
    attendanceAverage: pct(totalPresent, records.length),
  };
}

/**
 * Per-student overall percentage — the exact rule
 * transcriptController.computeOfferingPercentage uses for the Grades tab's
 * computed draft (fully-settled quiz attempts + graded assignment
 * submissions only), just computed for the whole roster at once from
 * already-loaded data instead of four queries per student.
 */
function computeStudentPercentages(data) {
  const maxByAssignment = new Map(data.assignments.map((a) => [String(a._id), a.maxScore]));
  const totals = new Map(); // studentId -> { earned, possible }
  const bump = (studentId, earned, possible) => {
    const k = String(studentId);
    const t = totals.get(k) || { earned: 0, possible: 0 };
    t.earned += earned;
    t.possible += possible;
    totals.set(k, t);
  };
  for (const a of data.attempts) {
    if (a.gradingComplete) bump(a.student, a.score || 0, a.maxScore || 0);
  }
  for (const s of data.submissions) {
    if (s.gradeStatus === "graded") bump(s.student, s.score || 0, maxByAssignment.get(String(s.assignment)) || 0);
  }
  return totals;
}

/**
 * The full class-analytics aggregation for one offering. Pure in-memory
 * work over loadOfferingData's result; exported for reuse/testing.
 */
function buildClassAnalytics(data) {
  // ── per-quiz summary + per-question item analysis + per-topic class average ──
  const attemptsByQuiz = new Map();
  for (const a of data.attempts) {
    const k = String(a.quiz);
    if (!attemptsByQuiz.has(k)) attemptsByQuiz.set(k, []);
    attemptsByQuiz.get(k).push(a);
  }

  const topicStats = new Map(); // topic -> { earned, possible, resolved }
  const quizSummaries = [];
  const items = [];
  let pendingGradingTotal = 0;

  for (const quiz of data.quizzes) {
    const qid = String(quiz._id);
    const questions = data.questionsByQuiz.get(qid) || [];
    const attempts = attemptsByQuiz.get(qid) || [];

    const settled = attempts.filter((a) => a.gradingComplete && a.maxScore > 0);
    const percentages = settled.map((a) => (a.score / a.maxScore) * 100);
    const settledEarned = settled.reduce((s, a) => s + (a.score || 0), 0);
    const settledPossible = settled.reduce((s, a) => s + (a.maxScore || 0), 0);
    const pendingGrading = attempts.filter((a) => !a.gradingComplete).length;
    pendingGradingTotal += pendingGrading;

    quizSummaries.push({
      quizId: quiz._id,
      title: quiz.title,
      isPublished: quiz.isPublished,
      questionCount: questions.length,
      maxScore: questions.reduce((s, q) => s + (q.type === "subjective" ? q.maxScore : 1), 0),
      attempts: attempts.length,
      gradedAttempts: settled.length,
      pendingGrading,
      averagePercentage: pct(settledEarned, settledPossible),
      highestPercentage: percentages.length ? Math.round(Math.max(...percentages) * 10) / 10 : null,
      lowestPercentage: percentages.length ? Math.round(Math.min(...percentages) * 10) / 10 : null,
    });

    for (const q of questions) {
      const topic = (q.topic || "").trim() || "Untagged";
      const bucket = topicStats.get(topic) || { earned: 0, possible: 0, resolved: 0 };
      let correct = 0;
      let resolvedCount = 0;
      let pendingCount = 0;
      let earnedSum = 0;
      const wrongCounts = [0, 0, 0, 0];

      for (const attempt of attempts) {
        const a = data.answersByAttempt.get(String(attempt._id))?.get(String(q._id));
        const r = resolveQuestion(q, a);
        if (!r.resolved) {
          pendingCount += 1;
          continue;
        }
        resolvedCount += 1;
        earnedSum += r.earned;
        bucket.earned += r.earned;
        bucket.possible += r.maxPoints;
        bucket.resolved += 1;
        if (q.type !== "subjective") {
          if (r.earned === 1) correct += 1;
          else if (a && a.selectedOptionIndex !== null && a.selectedOptionIndex !== undefined) {
            wrongCounts[a.selectedOptionIndex] += 1;
          }
        }
      }
      topicStats.set(topic, bucket);

      const item = {
        questionId: q._id,
        quizId: quiz._id,
        quizTitle: quiz.title,
        text: q.text,
        type: q.type,
        topic,
        responses: resolvedCount,
        pendingGrading: pendingCount,
      };
      if (q.type === "subjective") {
        item.maxScore = q.maxScore;
        item.averageScore = resolvedCount ? Math.round((earnedSum / resolvedCount) * 100) / 100 : null;
        item.percentage = pct(earnedSum, resolvedCount * q.maxScore);
      } else {
        item.correctCount = correct;
        item.percentage = pct(correct, resolvedCount);
        const maxWrong = Math.max(...wrongCounts);
        if (maxWrong > 0) {
          const idx = wrongCounts.indexOf(maxWrong);
          item.mostCommonWrongOption = { index: idx, text: q.options?.[idx] ?? "", count: maxWrong };
        } else {
          item.mostCommonWrongOption = null;
        }
      }
      items.push(item);
    }
  }

  // Hardest first; questions nobody has a resolved answer for yet go last.
  items.sort((a, b) => {
    if (a.percentage === null && b.percentage === null) return 0;
    if (a.percentage === null) return 1;
    if (b.percentage === null) return -1;
    return a.percentage - b.percentage;
  });

  const topics = Array.from(topicStats.entries())
    .filter(([, s]) => s.possible > 0)
    .map(([topic, s]) => ({
      topic,
      pointsEarned: s.earned,
      pointsPossible: s.possible,
      answersResolved: s.resolved,
      percentage: pct(s.earned, s.possible),
    }))
    .sort((a, b) => a.percentage - b.percentage);

  // ── students needing attention ──
  const totals = computeStudentPercentages(data);
  const studentRows = data.students.map((s) => {
    const t = totals.get(String(s._id)) || { earned: 0, possible: 0 };
    const att = data.attendanceByStudent.get(String(s._id));
    return {
      student: { _id: s._id, name: s.name, email: s.email },
      percentage: pct(t.earned, t.possible),
      earned: t.earned,
      possible: t.possible,
      attendancePercentage: att ? pct(att.present, att.total) : null,
    };
  });
  const withPct = studentRows.filter((r) => r.percentage !== null);
  const studentsNeedingAttention = withPct
    .filter((r) => r.percentage < ATTENTION_THRESHOLD)
    .sort((a, b) => a.percentage - b.percentage);
  const classAverage = withPct.length
    ? Math.round((withPct.reduce((s, r) => s + r.percentage, 0) / withPct.length) * 10) / 10
    : null;

  const pendingAssignmentGrading = data.submissions.filter((s) => s.gradeStatus === "pending").length;

  return {
    overview: {
      enrolledStudents: data.students.length,
      studentsWithGrades: withPct.length,
      classAverage,
      totalQuizzes: data.quizzes.length,
      totalAssignments: data.assignments.length,
      pendingQuizGrading: pendingGradingTotal,
      pendingAssignmentGrading,
      attendanceSessions: data.sessionCount,
      attendanceAverage: data.attendanceAverage,
      attentionThreshold: ATTENTION_THRESHOLD,
    },
    quizzes: quizSummaries,
    items,
    topics,
    studentsNeedingAttention,
  };
}

/**
 * GET /api/courses/:id/analytics (Admin or the course's Teacher) — :id is
 * a CourseOffering id. Class-level view of the same data the student
 * Analytics page shows per-student: per-quiz summary, per-question item
 * analysis, per-topic class average, students below 60% and the class
 * attendance average. Same HITL rule as everywhere else — a subjective
 * answer only counts once a Teacher graded it, and a quiz attempt only
 * enters averages once fully graded.
 */
const getClassAnalytics = asyncHandler(async (req, res) => {
  const offering = await loadManagedOffering(req, res);
  const data = await loadOfferingData(offering._id);
  res.status(200).json({ success: true, data: buildClassAnalytics(data) });
});

// ── CSV ──

/**
 * RFC 4180 field escaping, plus a formula-injection guard: a text cell
 * starting with = + - @ (or a tab/CR) would be evaluated by Excel as a
 * formula, so it gets a leading apostrophe. Numbers pass through untouched.
 */
function csvCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const slug = (s) =>
  String(s || "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Builds the gradebook as an array of rows (header first). Scores are
 * numeric cells with the max in the column header — never "4/6" strings,
 * which Excel silently turns into dates (6 April). Anything not yet final
 * says so in words instead of showing a provisional number, per HITL.
 */
function buildGradebookRows(data) {
  const header = ["Student Name", "Email"];
  for (const q of data.quizzes) {
    const max = (data.questionsByQuiz.get(String(q._id)) || []).reduce(
      (s, x) => s + (x.type === "subjective" ? x.maxScore : 1),
      0
    );
    header.push(`Quiz: ${q.title} (out of ${max})`);
  }
  for (const a of data.assignments) header.push(`Assignment: ${a.title} (out of ${a.maxScore})`);
  header.push("Attendance %", "Final Grade", "Final %");

  const attemptByKey = new Map(data.attempts.map((a) => [`${a.quiz}:${a.student}`, a]));
  const subByKey = new Map(data.submissions.map((s) => [`${s.assignment}:${s.student}`, s]));
  const gradeByStudent = new Map(data.grades.map((g) => [String(g.student), g]));

  const students = [...data.students].sort((a, b) => a.name.localeCompare(b.name));
  const rows = [header];
  for (const s of students) {
    const row = [s.name, s.email];
    for (const q of data.quizzes) {
      const a = attemptByKey.get(`${q._id}:${s._id}`);
      if (!a) row.push("Not attempted");
      else if (!a.gradingComplete) row.push("Pending review");
      else row.push(a.score ?? 0);
    }
    for (const asg of data.assignments) {
      const sub = subByKey.get(`${asg._id}:${s._id}`);
      if (!sub) row.push("Not submitted");
      else if (sub.gradeStatus !== "graded") row.push("Pending review");
      else row.push(sub.score ?? 0);
    }
    const att = data.attendanceByStudent.get(String(s._id));
    row.push(att ? pct(att.present, att.total) : "");
    const g = gradeByStudent.get(String(s._id));
    row.push(g ? g.finalLetter : "", g ? g.finalPercentage : "");
    rows.push(row);
  }
  return rows;
}

/**
 * GET /api/courses/:id/gradebook.csv (Admin or the course's Teacher)
 * One row per enrolled student. UTF-8 with a BOM so Excel detects the
 * encoding (otherwise non-ASCII names render as mojibake), CRLF line
 * endings per RFC 4180.
 */
const exportGradebook = asyncHandler(async (req, res) => {
  const offering = await loadManagedOffering(req, res);
  const data = await loadOfferingData(offering._id);
  const csv = toCsv(buildGradebookRows(data));

  const date = new Date().toISOString().slice(0, 10);
  const parts = ["gradebook", offering.course?.code, offering.sectionLabel, offering.term?.name, date]
    .map(slug)
    .filter(Boolean);
  const filename = `${parts.join("_")}.csv`;

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.status(200).send("\uFEFF" + csv);
});

module.exports = { getClassAnalytics, exportGradebook, buildClassAnalytics, csvCell };
