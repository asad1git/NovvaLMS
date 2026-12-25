const asyncHandler = require("express-async-handler");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const Assignment = require("../models/Assignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const Quiz = require("../models/Quiz");
const Question = require("../models/Question");
const Answer = require("../models/Answer");
const FeeChallan = require("../models/FeeChallan");
const { TERM_FIELDS } = require("./offeringController");
const { isCurrentTerm } = require("../utils/termStatus");

const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

function courseInfo(offering) {
  return {
    courseId: offering._id,
    courseCode: offering.course?.code,
    courseTitle: offering.course?.title,
  };
}

/** Flattens every current-term offering's weekly slots into one list. */
function buildSchedule(offerings) {
  const slots = [];
  for (const o of offerings) {
    if (isCurrentTerm(o.term) === false) continue;
    for (const s of o.schedule || []) {
      slots.push({
        ...courseInfo(o),
        sectionLabel: o.sectionLabel,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        room: s.room || "",
      });
    }
  }
  return slots.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));
}

/**
 * Quiz open/close dates are optional fields that may or may not exist on the
 * Quiz model (availableFrom/availableUntil). Read from a lean() document so
 * they're picked up when present and silently skipped when not.
 */
function quizItems(quizzes, offeringById, from, to) {
  const items = [];
  const inRange = (d) => d && !Number.isNaN(new Date(d).getTime()) && new Date(d) >= from && new Date(d) <= to;
  for (const q of quizzes) {
    const offering = offeringById.get(String(q.courseOffering));
    if (!offering) continue;
    if (inRange(q.availableFrom)) {
      items.push({ type: "quiz_opens", date: new Date(q.availableFrom), title: q.title, refId: q._id, ...courseInfo(offering) });
    }
    if (inRange(q.availableUntil)) {
      items.push({ type: "quiz_closes", date: new Date(q.availableUntil), title: q.title, refId: q._id, ...courseInfo(offering) });
    }
  }
  return items;
}

/**
 * GET /api/calendar/upcoming?days=30 (Student or Teacher)
 * Role-scoped "what's coming up" feed — always built from the caller's own
 * offerings/challans, never anyone else's:
 *  - Student: assignment due dates + quiz windows for enrolled offerings,
 *    their own unpaid fee challans, and the weekly class schedule of their
 *    current-term enrollments.
 *  - Teacher: assignment due dates + quiz windows for offerings they teach,
 *    pending HITL grading counts per offering, and their weekly schedule.
 * Range runs from the start of today to `days` ahead (default 30, max 90).
 */
/**
 * The calendar feed for one user, as a plain function so the parent portal can
 * show a linked child's feed through exactly the same logic (no parallel copy).
 * `userId` is the student or teacher whose own offerings are read.
 */
async function computeUpcoming({ userId, isTeacher, days: requestedDays }) {
  const days = Math.min(Math.max(parseInt(requestedDays, 10) || DEFAULT_DAYS, 1), MAX_DAYS);
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + (days + 1) * 864e5 - 1);

  let offeringFilter;
  if (isTeacher) {
    offeringFilter = { teacher: userId };
  } else {
    const offeringIds = (await Enrollment.find({ student: userId }).select("courseOffering")).map(
      (e) => e.courseOffering
    );
    offeringFilter = { _id: { $in: offeringIds } };
  }

  const offerings = await CourseOffering.find(offeringFilter)
    .populate("course", "title code")
    .populate("term", TERM_FIELDS);
  const offeringById = new Map(offerings.map((o) => [String(o._id), o]));
  const offeringIds = [...offeringById.keys()];

  const items = [];

  // Assignments due in range.
  const assignments = await Assignment.find({
    courseOffering: { $in: offeringIds },
    dueDate: { $gte: from, $lte: to },
  }).select("title dueDate courseOffering maxScore");

  if (isTeacher) {
    const counts = await AssignmentSubmission.aggregate([
      { $match: { assignment: { $in: assignments.map((a) => a._id) } } },
      { $group: { _id: "$assignment", count: { $sum: 1 } } },
    ]);
    const countById = new Map(counts.map((c) => [String(c._id), c.count]));
    for (const a of assignments) {
      const o = offeringById.get(String(a.courseOffering));
      items.push({
        type: "assignment_due",
        date: a.dueDate,
        title: a.title,
        refId: a._id,
        submittedCount: countById.get(String(a._id)) || 0,
        ...courseInfo(o),
      });
    }
  } else {
    const mine = await AssignmentSubmission.find({
      student: userId,
      assignment: { $in: assignments.map((a) => a._id) },
    }).select("assignment");
    const submitted = new Set(mine.map((s) => String(s.assignment)));
    for (const a of assignments) {
      const o = offeringById.get(String(a.courseOffering));
      items.push({
        type: "assignment_due",
        date: a.dueDate,
        title: a.title,
        refId: a._id,
        submitted: submitted.has(String(a._id)),
        ...courseInfo(o),
      });
    }
  }

  // Quiz windows (only if the Quiz model carries availableFrom/availableUntil).
  // Students only ever see published quizzes; a teacher sees their own drafts too.
  const quizFilter = { courseOffering: { $in: offeringIds } };
  if (!isTeacher) quizFilter.isPublished = true;
  const quizzes = await Quiz.find(quizFilter).lean();
  items.push(...quizItems(quizzes, offeringById, from, to));

  let pendingGrading = null;

  if (isTeacher) {
    // Pending subjective quiz answers (HITL) — same walk as
    // gradingController.getPendingGrades, but counted per offering.
    const quizById = new Map(quizzes.map((q) => [String(q._id), q]));
    const questions = await Question.find({ quiz: { $in: [...quizById.keys()] }, type: "subjective" }).select("_id quiz");
    const offeringByQuestion = new Map(
      questions.map((q) => [String(q._id), String(quizById.get(String(q.quiz)).courseOffering)])
    );
    const pendingAnswers = await Answer.find({
      question: { $in: [...offeringByQuestion.keys()] },
      gradeStatus: "pending",
    }).select("question");

    const allAssignments = await Assignment.find({ courseOffering: { $in: offeringIds } }).select("_id courseOffering");
    const offeringByAssignment = new Map(allAssignments.map((a) => [String(a._id), String(a.courseOffering)]));
    const pendingSubs = await AssignmentSubmission.find({
      assignment: { $in: [...offeringByAssignment.keys()] },
      gradeStatus: "pending",
    }).select("assignment");

    const byOffering = new Map();
    const bump = (offeringId, field) => {
      if (!byOffering.has(offeringId)) byOffering.set(offeringId, { quizAnswers: 0, assignmentSubmissions: 0 });
      byOffering.get(offeringId)[field] += 1;
    };
    pendingAnswers.forEach((a) => bump(offeringByQuestion.get(String(a.question)), "quizAnswers"));
    pendingSubs.forEach((s) => bump(offeringByAssignment.get(String(s.assignment)), "assignmentSubmissions"));

    const byCourse = [...byOffering.entries()].map(([offeringId, c]) => ({
      ...courseInfo(offeringById.get(offeringId)),
      ...c,
      total: c.quizAnswers + c.assignmentSubmissions,
    }));
    pendingGrading = { total: byCourse.reduce((sum, c) => sum + c.total, 0), byCourse };
  } else {
    const challans = await FeeChallan.find({
      student: userId,
      status: "unpaid",
      dueDate: { $gte: from, $lte: to },
    }).select("challanNumber amount dueDate description");
    for (const c of challans) {
      items.push({
        type: "fee_due",
        date: c.dueDate,
        title: `Fee challan ${c.challanNumber}`,
        refId: c._id,
        amount: c.amount,
        courseId: null,
        courseCode: null,
        courseTitle: null,
      });
    }
  }

  items.sort((a, b) => new Date(a.date) - new Date(b.date));

  return {
    range: { from, to, days },
    items,
    schedule: buildSchedule(offerings),
    pendingGrading,
  };
}

const getUpcoming = asyncHandler(async (req, res) => {
  const data = await computeUpcoming({
    userId: req.user._id,
    isTeacher: req.user.role === "teacher",
    days: req.query.days,
  });
  res.status(200).json({ success: true, data });
});

module.exports = { getUpcoming, computeUpcoming };
