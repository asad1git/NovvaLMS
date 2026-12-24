const path = require("path");
const asyncHandler = require("express-async-handler");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const Quiz = require("../models/Quiz");
const Question = require("../models/Question");
const QuizAttempt = require("../models/QuizAttempt");
const Answer = require("../models/Answer");
const Material = require("../models/Material");
const { assertCourseManager } = require("../utils/courseAccess");
const { MATERIALS_DIR } = require("../middleware/uploadMiddleware");
const { extractText } = require("../services/ragEngine");
const { getAIProvider } = require("../services/ai");
const { notifyUsers } = require("../utils/notify");
const { orderQuestions, displayOptions, toDisplayIndex } = require("../utils/quizShuffle");

const MAX_SOURCE_CHARS = 30000; // keeps the prompt size sane regardless of provider

/**
 * Parses/validates the optional availability-window + shuffle settings from a
 * request body. Only keys actually present are returned, so the same helper
 * backs both createQuiz (all defaults) and updateQuizSettings (partial).
 * Empty string / null clears a window bound ("no limit").
 */
function parseQuizSettings(body, res) {
  const out = {};
  for (const key of ["availableFrom", "availableUntil"]) {
    if (body[key] === undefined) continue;
    if (body[key] === null || body[key] === "") {
      out[key] = null;
      continue;
    }
    const d = new Date(body[key]);
    if (Number.isNaN(d.getTime())) {
      res.status(400);
      throw new Error(`${key} is not a valid date`);
    }
    out[key] = d;
  }
  for (const key of ["shuffleQuestions", "shuffleOptions"]) {
    if (body[key] !== undefined) out[key] = !!body[key];
  }
  return out;
}

function assertWindowOrder(res, availableFrom, availableUntil) {
  if (availableFrom && availableUntil && availableUntil <= availableFrom) {
    res.status(400);
    throw new Error("availableUntil must be after availableFrom");
  }
}

function isManagerOf(user, offering) {
  return user.role === "admin" || (user.role === "teacher" && String(offering.teacher) === String(user._id));
}

/**
 * US-08 substrate — POST /api/courses/:id/quizzes (Admin or the course's Teacher)
 * :id is a CourseOffering id. Quiz generation is manual for now (AI
 * generation is a later, separate story) — the teacher supplies
 * title/duration/questions directly.
 */
const createQuiz = asyncHandler(async (req, res) => {
  const offering = await CourseOffering.findById(req.params.id);
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);

  const { title, durationMinutes, questions } = req.body;

  if (!title || !durationMinutes) {
    res.status(400);
    throw new Error("Title and durationMinutes are required");
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    res.status(400);
    throw new Error("At least one question is required");
  }

  const settings = parseQuizSettings(req.body, res);
  assertWindowOrder(res, settings.availableFrom, settings.availableUntil);

  const quiz = await Quiz.create({
    courseOffering: offering._id,
    title,
    durationMinutes,
    createdBy: req.user._id,
    ...settings,
  });

  try {
    await Question.insertMany(
      questions.map((q, i) => ({
        quiz: quiz._id,
        type: q.type === "subjective" ? "subjective" : "mcq",
        text: q.text,
        options: q.type === "subjective" ? undefined : q.options,
        correctOptionIndex: q.type === "subjective" ? undefined : q.correctOptionIndex,
        maxScore: q.type === "subjective" ? q.maxScore || 5 : 1,
        order: i,
        topic: q.topic || "",
        explanation: q.explanation || "",
        modelAnswer: q.type === "subjective" ? q.modelAnswer || "" : "",
        useRubricForGrading: q.type === "subjective" ? !!q.useRubricForGrading : false,
      })),
      { ordered: true }
    );
  } catch (err) {
    // Standalone MongoDB (this project's local dev setup) doesn't support
    // multi-document transactions, so roll back manually on failure instead.
    await Quiz.deleteOne({ _id: quiz._id });
    res.status(400);
    throw new Error(`Invalid question data: ${err.message}`);
  }

  res.status(201).json({ success: true, data: quiz });
});

/**
 * GET /api/courses/:id/quizzes — role-scoped: Admin/owning Teacher see every
 * quiz (draft + published); an enrolled Student sees only published ones.
 * :id is a CourseOffering id.
 */
const getQuizzesForCourse = asyncHandler(async (req, res) => {
  const offering = await CourseOffering.findById(req.params.id);
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }

  const filter = { courseOffering: offering._id };

  if (!isManagerOf(req.user, offering)) {
    const enrolled = await Enrollment.exists({ student: req.user._id, courseOffering: offering._id });
    if (!enrolled) {
      res.status(403);
      throw new Error("You are not enrolled in this course");
    }
    filter.isPublished = true;
  }

  const quizzes = await Quiz.find(filter).sort({ createdAt: -1 });

  if (filter.isPublished) {
    // Student view: tag each quiz with this student's own attempt status so
    // the list can still offer Resume / View result on a quiz whose
    // availability window has since closed.
    const attempts = await QuizAttempt.find({ student: req.user._id, quiz: { $in: quizzes.map((q) => q._id) } }).select("quiz submittedAt");
    const byQuiz = new Map(attempts.map((a) => [String(a.quiz), a]));
    const data = quizzes.map((q) => {
      const a = byQuiz.get(String(q._id));
      return { ...q.toObject(), myAttemptStatus: a ? (a.submittedAt ? "submitted" : "in_progress") : null };
    });
    return res.status(200).json({ success: true, data });
  }

  res.status(200).json({ success: true, data: quizzes });
});

/**
 * GET /api/quizzes/:id — quiz + its questions. correctOptionIndex is only
 * ever included for the owning Teacher/Admin — never for a Student, who
 * could otherwise read the answer key straight out of the API response.
 */
const getQuizById = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);
  if (!quiz) {
    res.status(404);
    throw new Error("Quiz not found");
  }
  const offering = await CourseOffering.findById(quiz.courseOffering);
  const isManager = isManagerOf(req.user, offering);

  if (!isManager) {
    const enrolled = await Enrollment.exists({ student: req.user._id, courseOffering: offering._id });
    if (!enrolled) {
      res.status(403);
      throw new Error("You are not enrolled in this course");
    }
    if (!quiz.isPublished) {
      res.status(404); // don't reveal that a draft quiz exists to students
      throw new Error("Quiz not found");
    }
  }

  const questions = await Question.find({ quiz: quiz._id })
    .select(isManager ? "+correctOptionIndex +explanation +modelAnswer" : "")
    .sort({ order: 1 });

  res.status(200).json({ success: true, data: { quiz, questions } });
});

/**
 * PUT /api/quizzes/:id/publish (Admin or the course's Teacher)
 */
const publishQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);
  if (!quiz) {
    res.status(404);
    throw new Error("Quiz not found");
  }
  const offering = await CourseOffering.findById(quiz.courseOffering).populate("course", "title");
  assertCourseManager(req.user, res, offering);

  const wasPublished = quiz.isPublished;
  quiz.isPublished = req.body.isPublished !== undefined ? !!req.body.isPublished : !quiz.isPublished;
  await quiz.save();

  // Notify on the false -> true transition only — never on unpublish, and
  // never again if it's already published and gets toggled a second time.
  if (!wasPublished && quiz.isPublished) {
    const enrollments = await Enrollment.find({ courseOffering: offering._id }).select("student");
    await notifyUsers(
      enrollments.map((e) => e.student),
      {
        type: "quiz_published",
        title: `New quiz published: ${quiz.title}`,
        message: `A new quiz "${quiz.title}" is now available in ${offering.course.title}.`,
      }
    );
  }

  res.status(200).json({ success: true, data: quiz });
});

/**
 * US-08 — POST /api/quizzes/:id/attempts (Student only)
 * Idempotent start-or-resume: a fresh call creates the attempt; calling it
 * again just returns the same one (in progress or already submitted) so a
 * page refresh mid-quiz never loses or duplicates an attempt — the unique
 * (quiz, student) index is what makes this safe under a race.
 */
const startOrResumeAttempt = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);
  if (!quiz) {
    res.status(404);
    throw new Error("Quiz not found");
  }
  const enrolled = await Enrollment.exists({ student: req.user._id, courseOffering: quiz.courseOffering });
  if (!enrolled) {
    res.status(403);
    throw new Error("You are not enrolled in this course");
  }
  if (!quiz.isPublished) {
    res.status(404);
    throw new Error("Quiz not found");
  }

  let attempt = await QuizAttempt.findOne({ quiz: quiz._id, student: req.user._id });
  if (!attempt) {
    // The availability window gates STARTING only — resuming an attempt that
    // was started inside the window is always allowed (its own time limit,
    // enforced in attemptController.autosaveAnswer, still applies).
    const now = new Date();
    if (quiz.availableFrom && now < quiz.availableFrom) {
      res.status(403);
      throw new Error(`This quiz is not open yet — it opens on ${quiz.availableFrom.toUTCString()}`);
    }
    if (quiz.availableUntil && now > quiz.availableUntil) {
      res.status(403);
      throw new Error(`This quiz closed on ${quiz.availableUntil.toUTCString()}`);
    }
    try {
      attempt = await QuizAttempt.create({
        quiz: quiz._id,
        student: req.user._id,
        shuffleQuestions: !!quiz.shuffleQuestions,
        shuffleOptions: !!quiz.shuffleOptions,
      });
    } catch (err) {
      // Lost a start race against a concurrent request — the unique
      // (quiz, student) index guarantees the other one exists now.
      if (err.code !== 11000) throw err;
      attempt = await QuizAttempt.findOne({ quiz: quiz._id, student: req.user._id });
    }
  }

  // Questions in THIS attempt's display order (shuffled per attempt when
  // enabled, identity otherwise), never with the answer key. Saved MCQ
  // answers are translated into the same display index space so the
  // frontend can re-highlight them on resume.
  const rawQuestions = await Question.find({ quiz: quiz._id });
  const questions = orderQuestions(attempt, rawQuestions).map((q) => ({
    ...q.toObject(),
    options: displayOptions(attempt, q),
  }));
  const questionById = new Map(rawQuestions.map((q) => [String(q._id), q]));
  const answers = (await Answer.find({ attempt: attempt._id })).map((a) => {
    const obj = a.toObject();
    const q = questionById.get(String(a.question));
    if (q && q.type !== "subjective") obj.selectedOptionIndex = toDisplayIndex(attempt, q, a.selectedOptionIndex);
    return obj;
  });

  res.status(200).json({ success: true, data: { attempt, answers, questions } });
});

/**
 * PUT /api/quizzes/:id/settings (Admin or the course's Teacher)
 * Updates the availability window and/or shuffle flags on an existing quiz.
 * Shuffle changes only affect attempts started afterwards (each attempt
 * snapshots the flags at creation).
 */
const updateQuizSettings = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);
  if (!quiz) {
    res.status(404);
    throw new Error("Quiz not found");
  }
  const offering = await CourseOffering.findById(quiz.courseOffering);
  assertCourseManager(req.user, res, offering);

  const settings = parseQuizSettings(req.body, res);
  const nextFrom = settings.availableFrom !== undefined ? settings.availableFrom : quiz.availableFrom;
  const nextUntil = settings.availableUntil !== undefined ? settings.availableUntil : quiz.availableUntil;
  assertWindowOrder(res, nextFrom, nextUntil);

  const previousUntil = quiz.availableUntil ? new Date(quiz.availableUntil).getTime() : null;
  Object.assign(quiz, settings);
  await quiz.save();

  // A published quiz's deadline moving is something students need to know about.
  const nextUntilMs = quiz.availableUntil ? new Date(quiz.availableUntil).getTime() : null;
  if (quiz.isPublished && settings.availableUntil !== undefined && nextUntilMs !== previousUntil) {
    const [enrollments, populated] = await Promise.all([
      Enrollment.find({ courseOffering: offering._id }).select("student"),
      CourseOffering.findById(offering._id).populate("course", "title"),
    ]);
    await notifyUsers(
      enrollments.map((e) => e.student),
      {
        type: "deadline_changed",
        title: `Deadline updated: "${quiz.title}"`,
        message: quiz.availableUntil
          ? `"${quiz.title}" in ${populated.course.title} now closes ${new Date(quiz.availableUntil).toLocaleString()}.`
          : `"${quiz.title}" in ${populated.course.title} no longer has a closing time.`,
      }
    );
  }
  res.status(200).json({ success: true, data: quiz });
});

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /api/courses/:id/question-bank?q=&topic= (Admin or the course's Teacher)
 * Lists questions from every quiz in every offering taught by this
 * offering's teacher (for an Admin, the offering's teacher's bank), so a
 * teacher can copy earlier questions into a new quiz. Answer keys are
 * included because this route is manager-only — a student never reaches it
 * (route-level authorize + assertCourseManager). Copies, not references:
 * the frontend feeds the chosen questions into createQuiz as new data.
 */
const getQuestionBank = asyncHandler(async (req, res) => {
  const offering = await CourseOffering.findById(req.params.id);
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);

  const offerings = await CourseOffering.find({ teacher: offering.teacher })
    .select("course sectionLabel")
    .populate("course", "code title");
  const offeringById = new Map(offerings.map((o) => [String(o._id), o]));
  const quizzes = await Quiz.find({ courseOffering: { $in: offerings.map((o) => o._id) } }).select("title courseOffering");
  const quizById = new Map(quizzes.map((q) => [String(q._id), q]));

  const filter = { quiz: { $in: quizzes.map((q) => q._id) } };
  const text = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const topic = typeof req.query.topic === "string" ? req.query.topic.trim() : "";
  if (text) filter.text = { $regex: escapeRegex(text), $options: "i" };
  if (topic) filter.topic = { $regex: `^${escapeRegex(topic)}$`, $options: "i" };

  const questions = await Question.find(filter)
    .select("+correctOptionIndex +explanation +modelAnswer")
    .sort({ _id: -1 })
    .limit(300);

  const data = questions.map((q) => {
    const quiz = quizById.get(String(q.quiz));
    const off = quiz && offeringById.get(String(quiz.courseOffering));
    return {
      _id: q._id,
      type: q.type,
      text: q.text,
      options: q.type === "subjective" ? undefined : q.options,
      correctOptionIndex: q.type === "subjective" ? undefined : q.correctOptionIndex,
      maxScore: q.maxScore,
      topic: q.topic,
      explanation: q.explanation,
      modelAnswer: q.modelAnswer,
      useRubricForGrading: q.useRubricForGrading,
      sourceQuiz: quiz ? { _id: quiz._id, title: quiz.title } : null,
      sourceCourse: off?.course ? { code: off.course.code, title: off.course.title } : null,
    };
  });

  const topics = [...new Set((await Question.find({ quiz: { $in: quizzes.map((q) => q._id) } }).distinct("topic")).filter(Boolean))].sort();

  res.status(200).json({ success: true, data: { questions: data, topics } });
});

/**
 * GET /api/quizzes/:id/attempts — results roster (Admin or owning Teacher).
 */
const getAttemptsForQuiz = asyncHandler(async (req, res) => {
  const quiz = await Quiz.findById(req.params.id);
  if (!quiz) {
    res.status(404);
    throw new Error("Quiz not found");
  }
  const offering = await CourseOffering.findById(quiz.courseOffering);
  assertCourseManager(req.user, res, offering);

  const attempts = await QuizAttempt.find({ quiz: quiz._id })
    .populate("student", "name email")
    .sort({ submittedAt: -1 });

  res.status(200).json({ success: true, data: attempts });
});

/**
 * US-05 — POST /api/courses/:id/quizzes/generate (Admin or the course's Teacher)
 * :id is a CourseOffering id. Drafts questions from an uploaded PDF via the
 * configured AI provider (AI_PROVIDER env var) and returns them WITHOUT
 * saving anything — the teacher reviews/edits the draft in the same
 * question-builder UI used for manual creation, and nothing exists until
 * they call the existing `createQuiz` endpoint. This keeps the teacher in
 * control of quiz content, in the same spirit as CLAUDE.md's HITL rule for
 * grades. `includeSubjective` (optional, default false — preserves the
 * original MCQ-only behavior) lets the AI also draft subjective questions
 * alongside MCQs, each with a `modelAnswer` for the teacher to review before
 * it's ever used to grade anything. Every question, mcq or subjective, now
 * also gets an `explanation` — surfaced to a student only after they submit
 * their own attempt (see attemptController.getAttemptReview), never before.
 */
const generateQuizQuestions = asyncHandler(async (req, res) => {
  const offering = await CourseOffering.findById(req.params.id);
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);

  const { materialId, numQuestions, includeSubjective } = req.body;
  if (!materialId || !numQuestions || Number(numQuestions) < 1) {
    res.status(400);
    throw new Error("materialId and a positive numQuestions are required");
  }

  const material = await Material.findOne({ _id: materialId, courseOffering: offering._id });
  if (!material) {
    res.status(404);
    throw new Error("Material not found in this course");
  }
  const filePath = path.join(MATERIALS_DIR, material.fileUrl);
  let text;
  try {
    text = await extractText(filePath, material.fileType);
  } catch (err) {
    res.status(400);
    throw new Error(`Could not extract text from this material: ${err.message}`);
  }
  if (!text || text.trim().length < 100) {
    res.status(400);
    throw new Error("Could not extract enough text from this material to generate a quiz");
  }
  const truncated = text.length > MAX_SOURCE_CHARS ? text.slice(0, MAX_SOURCE_CHARS) : text;

  const provider = getAIProvider();
  let result;
  try {
    result = await provider.generateQuiz({
      text: truncated,
      numQuestions: Number(numQuestions),
      includeSubjective: !!includeSubjective,
    });
  } catch (err) {
    res.status(502);
    throw new Error(`AI quiz generation failed: ${err.message}`);
  }

  // Never trust external AI output blindly, even with JSON-schema
  // enforcement upstream — validate shape before it ever reaches the
  // question-builder UI or (later) the DB. A subjective question only
  // needs real text + a modelAnswer; an mcq question still needs the full
  // 4-option/correctOptionIndex shape exactly as before.
  const questions = (result.questions || [])
    .filter((q) => {
      if (!q || typeof q.text !== "string" || !q.text.trim()) return false;
      if (q.type === "subjective") {
        return typeof q.modelAnswer === "string" && q.modelAnswer.trim().length > 0;
      }
      return (
        Array.isArray(q.options) &&
        q.options.length === 4 &&
        q.options.every((o) => typeof o === "string" && o.trim().length > 0) &&
        Number.isInteger(q.correctOptionIndex) &&
        q.correctOptionIndex >= 0 &&
        q.correctOptionIndex <= 3
      );
    })
    .map((q) => ({
      type: q.type === "subjective" ? "subjective" : "mcq",
      text: q.text,
      options: q.type === "subjective" ? undefined : q.options,
      correctOptionIndex: q.type === "subjective" ? undefined : q.correctOptionIndex,
      maxScore: q.type === "subjective" ? 5 : 1,
      topic: typeof q.topic === "string" ? q.topic.trim().slice(0, 60) : "",
      explanation: typeof q.explanation === "string" ? q.explanation.trim().slice(0, 800) : "",
      modelAnswer: q.type === "subjective" && typeof q.modelAnswer === "string" ? q.modelAnswer.trim().slice(0, 3000) : "",
      // Always false on a fresh AI draft — the teacher opts a subjective
      // question INTO rubric grading explicitly in the question builder
      // after reviewing the AI's suggested model answer, never automatically.
      useRubricForGrading: false,
    }));

  if (questions.length === 0) {
    res.status(502);
    throw new Error("AI did not return any usable questions — try again");
  }

  res.status(200).json({ success: true, data: { questions } });
});

module.exports = {
  createQuiz,
  generateQuizQuestions,
  getQuizzesForCourse,
  getQuizById,
  publishQuiz,
  startOrResumeAttempt,
  getAttemptsForQuiz,
  updateQuizSettings,
  getQuestionBank,
};
