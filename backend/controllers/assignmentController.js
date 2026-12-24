const fs = require("fs");
const path = require("path");
const asyncHandler = require("express-async-handler");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const Assignment = require("../models/Assignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const { assertCourseAccess, assertCourseManager } = require("../utils/courseAccess");
const {
  ASSIGNMENT_QUESTIONS_DIR,
  ASSIGNMENT_SUBMISSIONS_DIR,
} = require("../middleware/uploadMiddleware");
const { extractText, computeChunkEmbeddings } = require("../services/ragEngine");
const { verifyFileSignature } = require("../utils/verifyFileSignature");
const { checkExtractability } = require("../utils/checkExtractability");
const { getAIProvider } = require("../services/ai");
const { notifyUsers } = require("../utils/notify");

// Capped the same way chatController caps a named-material's full text —
// generous for a question prompt or a student's write-up, without risking
// an enormous file blowing past the AI request size.
const MAX_GRADING_CONTEXT_CHARS = 20000;

/**
 * Runs the same signature + extraction checks a Material upload does
 * before attaching the file to the record (question doc or submission).
 * Returns the checks' warning (or null) — throws (via res/Error, same
 * pattern as every other controller) and cleans up the file if the
 * signature is wrong.
 */
async function verifyAndCheckUpload(req, res, dir) {
  if (!req.file) {
    res.status(400);
    throw new Error("A PDF, PPTX, DOCX, TXT, JPG, PNG, or ZIP file is required (field name: file, max 20MB)");
  }

  const fileType = path.extname(req.file.originalname).slice(1).toLowerCase();
  const filePath = path.join(dir, req.file.filename);

  const signatureMismatch = await verifyFileSignature(filePath, fileType);
  if (signatureMismatch) {
    fs.unlink(filePath, () => {}); // best-effort cleanup of the rejected upload
    res.status(400);
    throw new Error(signatureMismatch);
  }

  const { warning: textExtractionWarning, text } = await checkExtractability(filePath, fileType);
  return { fileType, textExtractionWarning, text };
}

/**
 * Fire-and-forget, same reasoning as materialController's
 * embedMaterialInBackground — only the question document feeds the
 * chatbot's ASSIGNMENT EXCERPTS (a submission is never RAG context), so
 * this is only ever called for a freshly-created Assignment.
 */
function embedAssignmentInBackground(assignmentId, text) {
  computeChunkEmbeddings(text)
    .then((embeddings) => {
      if (embeddings.length > 0) {
        return Assignment.updateOne({ _id: assignmentId }, { embeddings });
      }
    })
    .catch(() => {});
}

/**
 * HITL, mirrors attemptController.draftGradeInBackground exactly: drafts an
 * AI score + justification from the submission's extracted text against the
 * assignment's own question doc + description, saved as
 * aiDraftScore/aiDraftJustification only — never touches score/feedback/
 * gradeStatus, and runs after the HTTP response is already sent (a real AI
 * call is ~20s; nothing about submitting an assignment should make a
 * student wait that long). Reuses provider.gradeSubjective — no new AI
 * provider method needed, since "grade this free text against this
 * question, out of this max score" is exactly that contract already.
 * Failures are swallowed: the teacher just grades manually, same as before
 * this feature existed. `assignment` must have been fetched with
 * `.select("+modelAnswer")` for the rubric toggle to actually work here —
 * same select:false caveat as attemptController.draftGradeInBackground.
 */
async function draftAssignmentGradeInBackground(assignment, submissionId) {
  try {
    const submission = await AssignmentSubmission.findById(submissionId);
    if (!submission) return;

    const questionPath = path.join(ASSIGNMENT_QUESTIONS_DIR, assignment.fileUrl);
    const submissionPath = path.join(ASSIGNMENT_SUBMISSIONS_DIR, submission.fileUrl);

    const [questionFileText, answerText] = await Promise.all([
      extractText(questionPath, assignment.fileType).catch(() => ""),
      extractText(submissionPath, submission.fileType),
    ]);

    const question = [assignment.title, assignment.description, questionFileText]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, MAX_GRADING_CONTEXT_CHARS);

    const provider = getAIProvider();
    const draft = await provider.gradeSubjective({
      question,
      maxScore: assignment.maxScore,
      answer: answerText.slice(0, MAX_GRADING_CONTEXT_CHARS),
      modelAnswer: assignment.useRubricForGrading && assignment.modelAnswer ? assignment.modelAnswer : undefined,
    });

    submission.aiDraftScore = draft.score;
    submission.aiDraftJustification = draft.justification;
    await submission.save();
  } catch (err) {
    // Intentionally swallowed — see doc comment above.
  }
}

/**
 * POST /api/courses/:id/assignments (Admin or the course's Teacher)
 * :id is a CourseOffering id. The question document + a due date the
 * teacher picks now — the deadline that later decides on-time vs. late for
 * every submission.
 */
const createAssignment = asyncHandler(async (req, res) => {
  const offering = await CourseOffering.findById(req.params.id).populate("course", "title");
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);

  const { title, description, dueDate, maxScore, modelAnswer, useRubricForGrading } = req.body;
  if (!title || !dueDate || !maxScore) {
    res.status(400);
    throw new Error("title, dueDate, and maxScore are required");
  }

  const { fileType, textExtractionWarning, text } = await verifyAndCheckUpload(req, res, ASSIGNMENT_QUESTIONS_DIR);

  const assignment = await Assignment.create({
    courseOffering: offering._id,
    createdBy: req.user._id,
    title,
    description: description || "",
    dueDate,
    maxScore: Number(maxScore),
    modelAnswer: modelAnswer || "",
    // FormData sends booleans as the strings "true"/"false" — a bare
    // truthiness check would treat "false" as truthy, so compare explicitly.
    useRubricForGrading: useRubricForGrading === "true" || useRubricForGrading === true,
    fileName: req.file.originalname,
    fileUrl: req.file.filename,
    fileType,
    fileSize: req.file.size,
    textExtractionWarning,
  });

  const enrollments = await Enrollment.find({ courseOffering: offering._id }).select("student");
  await notifyUsers(
    enrollments.map((e) => e.student),
    {
      type: "assignment_posted",
      title: `New assignment: "${assignment.title}"`,
      message: `A new assignment has been posted in ${offering.course.title}, due ${new Date(assignment.dueDate).toLocaleString()}.`,
    }
  );

  res.status(201).json({ success: true, data: assignment });

  embedAssignmentInBackground(assignment._id, text);
});

/**
 * PUT /api/assignments/:id (Admin or the course's Teacher)
 * Edits an assignment's deadline (and optionally its title/description).
 * Extending or moving the deadline re-evaluates every existing submission's
 * `isLate` against the NEW deadline: a student who submitted after the old
 * deadline but before the new one is no longer marked late, which is what an
 * extension means. Every enrolled student is notified of a deadline change.
 */
const updateAssignment = asyncHandler(async (req, res) => {
  const assignment = await Assignment.findById(req.params.id);
  if (!assignment) {
    res.status(404);
    throw new Error("Assignment not found");
  }
  const offering = await CourseOffering.findById(assignment.courseOffering).populate("course", "title");
  assertCourseManager(req.user, res, offering);

  const { title, description, dueDate } = req.body;
  if (title !== undefined) {
    if (!String(title).trim()) {
      res.status(400);
      throw new Error("Title cannot be empty");
    }
    assignment.title = String(title).trim();
  }
  if (description !== undefined) assignment.description = String(description);

  let deadlineChanged = false;
  let lateRecomputed = 0;
  if (dueDate !== undefined) {
    const next = new Date(dueDate);
    if (!dueDate || Number.isNaN(next.getTime())) {
      res.status(400);
      throw new Error("dueDate must be a valid date");
    }
    deadlineChanged = next.getTime() !== new Date(assignment.dueDate).getTime();
    assignment.dueDate = next;
  }
  await assignment.save();

  if (deadlineChanged) {
    const submissions = await AssignmentSubmission.find({ assignment: assignment._id }).select("submittedAt isLate");
    const flips = submissions.filter((sub) => (sub.submittedAt > assignment.dueDate) !== sub.isLate);
    await Promise.all(
      flips.map((sub) => AssignmentSubmission.updateOne({ _id: sub._id }, { isLate: sub.submittedAt > assignment.dueDate }))
    );
    lateRecomputed = flips.length;

    const enrollments = await Enrollment.find({ courseOffering: offering._id }).select("student");
    await notifyUsers(
      enrollments.map((e) => e.student),
      {
        type: "deadline_changed",
        title: `Deadline updated: "${assignment.title}"`,
        message: `The deadline for "${assignment.title}" in ${offering.course.title} is now ${new Date(assignment.dueDate).toLocaleString()}.`,
      }
    );
  }

  res.status(200).json({ success: true, data: { assignment, deadlineChanged, lateRecomputed } });
});

/**
 * GET /api/courses/:id/assignments — :id is a CourseOffering id. Same
 * envelope shape regardless of role ({ assignments }), role-appropriate
 * contents per entry, matching attendanceController.listSessions' own
 * pattern:
 *  - Admin/Teacher: submissionStats (submitted/late/graded counts against
 *    the current roster size).
 *  - Student: their own submission status (or null if not yet submitted)
 *    plus isPastDue, so the UI knows whether to show "Submit" or
 *    "Submit Late".
 */
const getAssignmentsForCourse = asyncHandler(async (req, res) => {
  const offering = await assertCourseAccess(req.user, res, req.params.id);
  const isManager = req.user.role === "admin" || String(offering.teacher) === String(req.user._id);
  // Only a manager gets modelAnswer re-selected — this response spreads
  // `...a.toObject()` for BOTH roles below, so leaving it select:false by
  // default for a student is what actually keeps the rubric answer from
  // leaking before they've even submitted.
  const assignments = await Assignment.find({ courseOffering: offering._id })
    .select(isManager ? "+modelAnswer" : "")
    .sort({ dueDate: -1 });
  const now = new Date();

  if (isManager) {
    const totalEnrolled = await Enrollment.countDocuments({ courseOffering: offering._id });
    const data = await Promise.all(
      assignments.map(async (a) => {
        const submissions = await AssignmentSubmission.find({ assignment: a._id });
        return {
          ...a.toObject(),
          submissionStats: {
            totalEnrolled,
            submittedCount: submissions.length,
            lateCount: submissions.filter((s) => s.isLate).length,
            gradedCount: submissions.filter((s) => s.gradeStatus === "graded").length,
          },
        };
      })
    );
    return res.status(200).json({ success: true, data });
  }

  const mySubmissions = await AssignmentSubmission.find({
    assignment: { $in: assignments.map((a) => a._id) },
    student: req.user._id,
  });
  const submissionByAssignment = new Map(mySubmissions.map((s) => [String(s.assignment), s]));

  const data = assignments.map((a) => ({
    ...a.toObject(),
    isPastDue: now > a.dueDate,
    mySubmission: submissionByAssignment.get(String(a._id)) || null,
  }));

  res.status(200).json({ success: true, data });
});

/**
 * GET /api/assignments/:id/download — Admin, the owning Teacher, or an
 * enrolled Student. The question document stays downloadable at any time,
 * before or after the deadline — a late submitter still needs the prompt.
 */
const downloadAssignmentFile = asyncHandler(async (req, res) => {
  const assignment = await Assignment.findById(req.params.id);
  if (!assignment) {
    res.status(404);
    throw new Error("Assignment not found");
  }
  await assertCourseAccess(req.user, res, assignment.courseOffering);

  const filePath = path.join(ASSIGNMENT_QUESTIONS_DIR, assignment.fileUrl);
  res.download(filePath, assignment.fileName);
});

/**
 * POST /api/assignments/:id/submit (Student, enrolled)
 * No hard cutoff — a submission after the due date is still accepted, just
 * flagged `isLate` (computed once, here, against the deadline as it stood
 * at submit time) so the teacher can see who submitted on time vs. late.
 * Resubmitting before grading replaces the file in place (same _id, same
 * pattern as materialController.replaceMaterial); once graded, the
 * submission is locked — matches this project's HITL principle that a
 * teacher's decision is the final word.
 */
const submitAssignment = asyncHandler(async (req, res) => {
  // +modelAnswer: this `assignment` doc is passed to
  // draftAssignmentGradeInBackground below, which needs it for the rubric
  // toggle to actually do anything — select:false means a plain findById
  // would silently give `undefined` regardless of useRubricForGrading.
  const assignment = await Assignment.findById(req.params.id).select("+modelAnswer");
  if (!assignment) {
    res.status(404);
    throw new Error("Assignment not found");
  }
  const enrolled = await Enrollment.exists({ student: req.user._id, courseOffering: assignment.courseOffering });
  if (!enrolled) {
    res.status(403);
    throw new Error("You are not enrolled in this course");
  }

  const existing = await AssignmentSubmission.findOne({ assignment: assignment._id, student: req.user._id });
  if (existing && existing.gradeStatus === "graded") {
    res.status(400);
    throw new Error("This assignment has already been graded and can no longer be resubmitted");
  }

  const { fileType, textExtractionWarning } = await verifyAndCheckUpload(req, res, ASSIGNMENT_SUBMISSIONS_DIR);
  const submittedAt = new Date();
  const isLate = submittedAt > assignment.dueDate;

  let submission;
  if (existing) {
    const oldFileUrl = existing.fileUrl;
    existing.fileName = req.file.originalname;
    existing.fileUrl = req.file.filename;
    existing.fileType = fileType;
    existing.fileSize = req.file.size;
    existing.submittedAt = submittedAt;
    existing.isLate = isLate;
    existing.aiDraftScore = null;
    existing.aiDraftJustification = "";
    submission = await existing.save();
    fs.unlink(path.join(ASSIGNMENT_SUBMISSIONS_DIR, oldFileUrl), () => {}); // best-effort, only after the new file is safely attached
  } else {
    submission = await AssignmentSubmission.create({
      assignment: assignment._id,
      student: req.user._id,
      fileName: req.file.originalname,
      fileUrl: req.file.filename,
      fileType,
      fileSize: req.file.size,
      submittedAt,
      isLate,
    });
  }

  const responseData = textExtractionWarning ? { ...submission.toObject(), textExtractionWarning } : submission;
  res.status(200).json({ success: true, data: responseData });

  // Fire-and-forget, intentionally not awaited — see doc comment above.
  draftAssignmentGradeInBackground(assignment, submission._id).catch(() => {});
});

/**
 * GET /api/assignments/:id/submissions (Admin or the course's Teacher)
 * Full roster view: every submission plus which enrolled students haven't
 * submitted at all — mirrors attendanceController's auto-seeded roster
 * visibility, so a teacher can see gaps, not just what exists.
 */
const getSubmissionsForAssignment = asyncHandler(async (req, res) => {
  // +modelAnswer: this endpoint is manager-only (assertCourseManager right
  // below), so the teacher/admin viewing this roster should see the rubric
  // answer they wrote, not have it silently hidden by select:false.
  const assignment = await Assignment.findById(req.params.id).select("+modelAnswer");
  if (!assignment) {
    res.status(404);
    throw new Error("Assignment not found");
  }
  const offering = await CourseOffering.findById(assignment.courseOffering);
  assertCourseManager(req.user, res, offering);

  const [submissions, enrollments] = await Promise.all([
    AssignmentSubmission.find({ assignment: assignment._id }).populate("student", "name email").sort({ submittedAt: 1 }),
    Enrollment.find({ courseOffering: offering._id }).populate("student", "name email"),
  ]);

  const submittedIds = new Set(submissions.map((s) => String(s.student._id)));
  const notSubmitted = enrollments
    .map((e) => e.student)
    .filter((s) => !submittedIds.has(String(s._id)));

  res.status(200).json({ success: true, data: { assignment, submissions, notSubmitted } });
});

/**
 * GET /api/assignments/submissions/:id/download — Admin, the owning
 * Teacher, or the submitting Student themselves.
 */
const downloadSubmissionFile = asyncHandler(async (req, res) => {
  const submission = await AssignmentSubmission.findById(req.params.id);
  if (!submission) {
    res.status(404);
    throw new Error("Submission not found");
  }

  const isOwner = String(submission.student) === String(req.user._id);
  if (!isOwner) {
    const assignment = await Assignment.findById(submission.assignment);
    const offering = await CourseOffering.findById(assignment.courseOffering);
    assertCourseManager(req.user, res, offering);
  }

  const filePath = path.join(ASSIGNMENT_SUBMISSIONS_DIR, submission.fileUrl);
  res.download(filePath, submission.fileName);
});

/**
 * PUT /api/assignments/submissions/:id (Admin or the course's Teacher)
 * HITL approve/override step, mirrors gradingController.gradeAnswer: the
 * frontend pre-fills score/feedback from aiDraftScore/aiDraftJustification,
 * but whatever the Teacher actually submits here becomes the one and only
 * final grade — the AI's draft never counts on its own.
 */
const gradeSubmission = asyncHandler(async (req, res) => {
  const submission = await AssignmentSubmission.findById(req.params.id);
  if (!submission) {
    res.status(404);
    throw new Error("Submission not found");
  }

  const assignment = await Assignment.findById(submission.assignment);
  const offering = await CourseOffering.findById(assignment.courseOffering).populate("course", "title");
  assertCourseManager(req.user, res, offering);

  const { score, feedback } = req.body;
  if (score === undefined || score === null || score < 0 || score > assignment.maxScore) {
    res.status(400);
    throw new Error(`Score must be between 0 and ${assignment.maxScore}`);
  }

  submission.score = score;
  submission.feedback = feedback || "";
  submission.gradeStatus = "graded";
  submission.gradedBy = req.user._id;
  submission.gradedAt = new Date();
  await submission.save();

  await notifyUsers([submission.student], {
    type: "assignment_graded",
    title: `Your assignment "${assignment.title}" has been graded`,
    message: `Your grade for "${assignment.title}" in ${offering.course.title} is now final: ${submission.score}/${assignment.maxScore}.`,
  });

  res.status(200).json({ success: true, data: submission });
});

module.exports = {
  updateAssignment,
  createAssignment,
  getAssignmentsForCourse,
  downloadAssignmentFile,
  submitAssignment,
  getSubmissionsForAssignment,
  downloadSubmissionFile,
  gradeSubmission,
};
