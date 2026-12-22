const Question = require("../models/Question");
const Answer = require("../models/Answer");
const QuizAttempt = require("../models/QuizAttempt");

/**
 * The one definition of how a single Question/Answer pair resolves — shared
 * by recomputeAttemptScore below and the teacher-side class analytics
 * (classAnalyticsController.js). `q` must have been loaded with
 * `+correctOptionIndex`. MCQ is always resolved inline (1 point, correct or
 * not); a subjective answer is only resolved once a Teacher has graded it
 * (HITL) — until then it earns nothing and `resolved` is false, so callers
 * can exclude it from any accuracy figure.
 *
 * Returns { resolved, earned, maxPoints }.
 */
function resolveQuestion(q, a) {
  if (q.type === "subjective") {
    if (a && a.gradeStatus === "graded") return { resolved: true, earned: a.score || 0, maxPoints: q.maxScore };
    return { resolved: false, earned: 0, maxPoints: q.maxScore };
  }
  const correct = !!a && a.selectedOptionIndex === q.correctOptionIndex;
  return { resolved: true, earned: correct ? 1 : 0, maxPoints: 1 };
}

/**
 * Recomputes an attempt's score/maxScore/gradingComplete from scratch by
 * comparing every Question against its Answer. MCQ questions are graded
 * inline (always resolved); a subjective question only contributes once its
 * Answer has been graded by a Teacher — until then `gradingComplete` stays
 * false and the reported score is provisional (MCQ points only).
 *
 * Called both right after submission (US-08) and every time a Teacher grades
 * one more subjective answer (HITL) — the second caller is why this lives in
 * its own module rather than inline in one controller.
 */
async function recomputeAttemptScore(attemptId) {
  const attempt = await QuizAttempt.findById(attemptId);
  const questions = await Question.find({ quiz: attempt.quiz }).select("+correctOptionIndex");
  const answers = await Answer.find({ attempt: attempt._id });
  const answerByQuestion = new Map(answers.map((a) => [String(a.question), a]));

  let score = 0;
  let maxScore = 0;
  let gradingComplete = true;

  for (const q of questions) {
    const r = resolveQuestion(q, answerByQuestion.get(String(q._id)));
    maxScore += r.maxPoints;
    score += r.earned;
    if (!r.resolved) gradingComplete = false;
  }

  attempt.score = score;
  attempt.maxScore = maxScore;
  attempt.totalQuestions = questions.length;
  attempt.gradingComplete = gradingComplete;
  await attempt.save();

  return attempt;
}

module.exports = { recomputeAttemptScore, resolveQuestion };
