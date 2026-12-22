/**
 * Deterministic per-attempt shuffling for quizzes.
 *
 * Nothing about the shuffled layout is stored: every order is derived from
 * the attempt's own _id (plus a question's _id), so the same attempt always
 * sees the same order — a resume after refresh is stable — while two
 * different students' attempts (different _ids) get different orders.
 *
 * Index spaces: `optionOrder[displayIndex] = originalIndex`. Answers are
 * always STORED in the original index space (Answer.selectedOptionIndex), so
 * utils/scoring.js, analytics, and the teacher results view never need to
 * know shuffling exists. Translation happens only at the API edge:
 * toOriginalIndex on autosave, toDisplayIndex when echoing answers back.
 */

// FNV-1a 32-bit — small, fast, good enough spread for a PRNG seed.
function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32 — tiny seeded PRNG returning floats in [0, 1).
function seededRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** optionOrder for one MCQ question within one attempt (identity if shuffling is off). */
function getOptionOrder(attempt, questionId, optionCount = 4) {
  const order = Array.from({ length: optionCount }, (_, i) => i);
  if (!attempt.shuffleOptions) return order;
  const rand = seededRandom(hashString(`${attempt._id}:opts:${questionId}`));
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * Returns the questions in this attempt's display order. Sorting by a
 * per-(attempt, question) hash rather than Fisher-Yates over the array keeps
 * each question's position independent of the rest of the set.
 */
function orderQuestions(attempt, questions) {
  const sorted = [...questions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!attempt.shuffleQuestions) return sorted;
  const key = (q) => hashString(`${attempt._id}:q:${q._id}`);
  return sorted.sort((a, b) => key(a) - key(b) || (a.order ?? 0) - (b.order ?? 0));
}

function toOriginalIndex(attempt, question, displayIndex) {
  if (displayIndex === null || displayIndex === undefined) return displayIndex;
  const order = getOptionOrder(attempt, question._id, (question.options || []).length || 4);
  return order[displayIndex] ?? displayIndex;
}

function toDisplayIndex(attempt, question, originalIndex) {
  if (originalIndex === null || originalIndex === undefined) return originalIndex;
  const order = getOptionOrder(attempt, question._id, (question.options || []).length || 4);
  const idx = order.indexOf(originalIndex);
  return idx === -1 ? originalIndex : idx;
}

/** Options re-arranged into display order (unchanged for subjective / no options). */
function displayOptions(attempt, question) {
  if (!Array.isArray(question.options) || question.options.length === 0) return question.options;
  const order = getOptionOrder(attempt, question._id, question.options.length);
  return order.map((orig) => question.options[orig]);
}

module.exports = {
  hashString,
  seededRandom,
  getOptionOrder,
  orderQuestions,
  toOriginalIndex,
  toDisplayIndex,
  displayOptions,
};
