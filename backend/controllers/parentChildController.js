const asyncHandler = require("express-async-handler");
const ParentLink = require("../models/ParentLink");
const Enrollment = require("../models/Enrollment");
const CourseOffering = require("../models/CourseOffering");
const AttendanceSession = require("../models/AttendanceSession");
const AttendanceRecord = require("../models/AttendanceRecord");
const Assignment = require("../models/Assignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const FeeChallan = require("../models/FeeChallan");
const { TERM_FIELDS } = require("./offeringController");
const { isCurrentTerm } = require("../utils/termStatus");
const { computeUpcoming } = require("./calendarController");

/**
 * Parent portal: read-only views of a linked child's attendance, assignments,
 * fees and upcoming deadlines. Every handler starts with the same ParentLink
 * check, the whole access boundary (route-level `authorize("parent")` keeps
 * every other role out): a parent only ever sees a student they are linked to.
 * Grades follow HITL: an assignment score is shown only once a teacher has
 * graded it, never the AI draft.
 */

const PRESENT_STATUSES = ["present", "late"]; // same rule as attendanceController

async function assertLinked(req, res) {
  const linked = await ParentLink.exists({ parent: req.user._id, student: req.params.studentId });
  if (!linked) {
    res.status(403);
    throw new Error("You are not linked to this student");
  }
  return req.params.studentId;
}

async function childOfferings(studentId) {
  const offeringIds = (await Enrollment.find({ student: studentId }).select("courseOffering")).map((e) => e.courseOffering);
  return CourseOffering.find({ _id: { $in: offeringIds } })
    .populate("course", "title code")
    .populate("teacher", "name")
    .populate("term", TERM_FIELDS);
}

function courseFields(o) {
  return {
    offeringId: o._id,
    courseCode: o.course?.code || "",
    courseTitle: o.course?.title || "",
    teacherName: o.teacher?.name || "",
    termName: o.term?.name || "",
    isCurrentTerm: isCurrentTerm(o.term),
  };
}

function pct(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

/** GET /api/parent-links/:studentId/attendance (Parent, linked) */
const getChildAttendance = asyncHandler(async (req, res) => {
  const studentId = await assertLinked(req, res);
  const offerings = await childOfferings(studentId);
  const sessions = await AttendanceSession.find({ courseOffering: { $in: offerings.map((o) => o._id) } }).select(
    "courseOffering date topic"
  );
  const records = await AttendanceRecord.find({ session: { $in: sessions.map((s) => s._id) }, student: studentId }).select(
    "session status"
  );
  const statusBySession = new Map(records.map((r) => [String(r.session), r.status]));

  let totalMarked = 0;
  let totalAttended = 0;
  const courses = offerings.map((o) => {
    const mine = sessions
      .filter((s) => String(s.courseOffering) === String(o._id))
      .map((s) => ({ date: s.date, topic: s.topic, status: statusBySession.get(String(s._id)) || null }))
      .filter((s) => s.status !== null)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    const counts = { present: 0, late: 0, absent: 0, excused: 0 };
    mine.forEach((s) => (counts[s.status] = (counts[s.status] || 0) + 1));
    const attended = mine.filter((s) => PRESENT_STATUSES.includes(s.status)).length;
    totalMarked += mine.length;
    totalAttended += attended;
    return { ...courseFields(o), totalSessions: mine.length, ...counts, percentage: pct(attended, mine.length), recent: mine.slice(0, 5) };
  });

  courses.sort((a, b) => Number(b.isCurrentTerm) - Number(a.isCurrentTerm) || a.courseCode.localeCompare(b.courseCode));
  res.status(200).json({
    success: true,
    data: { courses, overall: { totalSessions: totalMarked, percentage: pct(totalAttended, totalMarked) } },
  });
});

/** GET /api/parent-links/:studentId/assignments (Parent, linked) */
const getChildAssignments = asyncHandler(async (req, res) => {
  const studentId = await assertLinked(req, res);
  const offerings = await childOfferings(studentId);
  const offeringById = new Map(offerings.map((o) => [String(o._id), o]));
  const assignments = await Assignment.find({ courseOffering: { $in: [...offeringById.keys()] } })
    .select("title dueDate maxScore courseOffering")
    .sort({ dueDate: -1 });
  const submissions = await AssignmentSubmission.find({
    student: studentId,
    assignment: { $in: assignments.map((a) => a._id) },
  }).select("assignment submittedAt isLate gradeStatus score feedback");
  const subByAssignment = new Map(submissions.map((s) => [String(s.assignment), s]));

  const now = Date.now();
  const items = assignments.map((a) => {
    const sub = subByAssignment.get(String(a._id));
    const graded = sub?.gradeStatus === "graded";
    let status;
    if (graded) status = "graded";
    else if (sub) status = sub.isLate ? "submitted_late" : "submitted";
    else status = new Date(a.dueDate).getTime() < now ? "missing" : "not_submitted";
    return {
      _id: a._id,
      title: a.title,
      dueDate: a.dueDate,
      maxScore: a.maxScore,
      ...courseFields(offeringById.get(String(a.courseOffering))),
      status,
      submittedAt: sub?.submittedAt || null,
      isLate: !!sub?.isLate,
      // HITL: only the teacher's final grade, never an AI draft.
      score: graded ? sub.score : null,
      feedback: graded ? sub.feedback || "" : null,
    };
  });

  const summary = {
    total: items.length,
    graded: items.filter((i) => i.status === "graded").length,
    submitted: items.filter((i) => i.status === "submitted" || i.status === "submitted_late").length,
    late: items.filter((i) => i.isLate).length,
    missing: items.filter((i) => i.status === "missing").length,
    upcoming: items.filter((i) => i.status === "not_submitted").length,
  };
  res.status(200).json({ success: true, data: { assignments: items, summary } });
});

/** GET /api/parent-links/:studentId/fees (Parent, linked) */
const getChildFees = asyncHandler(async (req, res) => {
  const studentId = await assertLinked(req, res);
  const challans = await FeeChallan.find({ student: studentId })
    .select("challanNumber amount dueDate description status createdAt")
    .sort({ dueDate: -1 });
  const unpaid = challans.filter((c) => c.status === "unpaid");
  res.status(200).json({
    success: true,
    data: {
      challans,
      summary: {
        total: challans.length,
        unpaidCount: unpaid.length,
        unpaidAmount: unpaid.reduce((sum, c) => sum + c.amount, 0),
        overdueCount: unpaid.filter((c) => new Date(c.dueDate).getTime() < Date.now()).length,
      },
    },
  });
});

/** GET /api/parent-links/:studentId/upcoming (Parent, linked) — the child's own calendar feed. */
const getChildUpcoming = asyncHandler(async (req, res) => {
  const studentId = await assertLinked(req, res);
  const data = await computeUpcoming({ userId: studentId, isTeacher: false, days: req.query.days });
  res.status(200).json({ success: true, data });
});

module.exports = { getChildAttendance, getChildAssignments, getChildFees, getChildUpcoming };
