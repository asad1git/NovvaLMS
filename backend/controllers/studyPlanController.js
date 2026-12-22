const asyncHandler = require("express-async-handler");
const Material = require("../models/Material");
const { assertCourseAccess } = require("../utils/courseAccess");
const { computeAnalyticsForStudent } = require("./analyticsController");
const { buildCourseChunks } = require("./chatController");
const { selectRelevantChunksSemantic } = require("../services/ragEngine");
const { getAIProvider } = require("../services/ai");

const MAX_TOPICS = 3;
const CHUNKS_PER_TOPIC = 3;
const REVISION_CHUNKS = 8;
const MAX_CONTEXT_CHARS = 14000;
const MAX_FLASHCARDS = 5;
// "Untagged" is analytics' bucket for questions with no topic tag — not a
// real concept, so there's nothing meaningful to retrieve or revise for it.
const UNTAGGED = "Untagged";

/**
 * A spread of chunks across every material (round-robin), for revision mode
 * where there is no weak topic to rank against.
 */
function sampleRevisionChunks(chunks, limit) {
  const byMaterial = new Map();
  for (const c of chunks) {
    const key = String(c.materialId);
    if (!byMaterial.has(key)) byMaterial.set(key, []);
    byMaterial.get(key).push(c);
  }
  const queues = [...byMaterial.values()];
  const out = [];
  for (let i = 0; out.length < limit && queues.some((q) => i < q.length); i += 1) {
    for (const q of queues) {
      if (i < q.length && out.length < limit) out.push(q[i]);
    }
  }
  return out;
}

/**
 * Context is academic content only: lecture excerpts tagged with their
 * material title, plus the list of material titles. No student name,
 * email or registration number is ever part of it (CLAUDE.md's PII rule).
 */
function buildContext(chunks, materialTitles) {
  let excerpts = "";
  for (const c of chunks) {
    const piece = `[From: ${c.materialTitle}]\n${c.text}\n\n`;
    if (excerpts.length + piece.length > MAX_CONTEXT_CHARS) break;
    excerpts += piece;
  }
  return (
    `AVAILABLE MATERIALS:\n${materialTitles.map((t) => `- ${t}`).join("\n")}\n\n` +
    `LECTURE EXCERPTS:\n${excerpts.trim()}`
  );
}

/**
 * Never trust AI output blindly: cap the plan at MAX_TOPICS entries, keep
 * only material titles that genuinely exist in this course (matched
 * case-insensitively, returned in their real spelling), and drop empty or
 * malformed flashcards.
 */
function sanitizePlan(rawPlan, materialTitles) {
  const titleByLower = new Map(materialTitles.map((t) => [t.toLowerCase().trim(), t]));
  return (Array.isArray(rawPlan) ? rawPlan : [])
    .filter((e) => e && typeof e.topic === "string" && e.topic.trim())
    .slice(0, MAX_TOPICS)
    .map((e) => ({
      topic: e.topic.trim(),
      focusNote: typeof e.focusNote === "string" ? e.focusNote.trim() : "",
      revisionMaterials: [
        ...new Set(
          (Array.isArray(e.revisionMaterials) ? e.revisionMaterials : [])
            .filter((t) => typeof t === "string")
            .map((t) => titleByLower.get(t.toLowerCase().trim()))
            .filter(Boolean)
        ),
      ],
      flashcards: (Array.isArray(e.flashcards) ? e.flashcards : [])
        .filter((f) => f && typeof f.front === "string" && typeof f.back === "string" && f.front.trim() && f.back.trim())
        .slice(0, MAX_FLASHCARDS)
        .map((f) => ({ front: f.front.trim(), back: f.back.trim() })),
    }));
}

/**
 * POST /api/courses/:id/study-plan (Student, enrolled only). :id is a
 * CourseOffering id. Takes the student's course-scoped weak topics from the
 * same US-11 aggregation Analytics uses, retrieves the most relevant
 * lecture chunks for each via the existing RAG pipeline (semantic search,
 * degrading to keyword overlap without embeddings), and asks the AI for a
 * short study plan + flashcards grounded strictly in those chunks. With no
 * weak topics it builds a light revision set from the course material
 * instead. Not persisted — regenerating is cheap and always reflects the
 * latest quiz results.
 */
const generateStudyPlan = asyncHandler(async (req, res) => {
  const offering = await assertCourseAccess(req.user, res, req.params.id);

  const analytics = await computeAnalyticsForStudent(req.user._id, { courseOfferingId: offering._id });
  const weakTopics = (analytics.overall.weakTopics || [])
    .filter((t) => t.topic && t.topic !== UNTAGGED)
    .slice(0, MAX_TOPICS);

  const materials = await Material.find({ courseOffering: offering._id }).select("title").sort({ createdAt: 1 });
  const materialTitles = materials.map((m) => m.title);

  const chunks = await buildCourseChunks(offering._id);
  if (chunks.length === 0) {
    res.status(400);
    throw new Error(
      "No readable lecture material has been uploaded for this course yet, so a study plan can't be generated."
    );
  }

  let selected = [];
  if (weakTopics.length > 0) {
    const seen = new Set();
    for (const t of weakTopics) {
      const found = await selectRelevantChunksSemantic(chunks, t.topic, CHUNKS_PER_TOPIC);
      for (const c of found) {
        const key = `${c.materialId}:${c.text}`;
        if (!seen.has(key)) {
          seen.add(key);
          selected.push(c);
        }
      }
    }
  }
  if (selected.length === 0) {
    selected = sampleRevisionChunks(chunks, REVISION_CHUNKS);
  }

  const mode = weakTopics.length > 0 ? "weak_topics" : "revision";
  const topics = weakTopics.map((t) => t.topic);

  let result;
  try {
    result = await getAIProvider().generateStudyPlan({ context: buildContext(selected, materialTitles), topics });
  } catch (err) {
    res.status(502);
    throw new Error(`AI study plan generation failed: ${err.message}`);
  }

  const plan = sanitizePlan(result?.plan, materialTitles);
  if (plan.length === 0) {
    res.status(502);
    throw new Error("AI study plan generation failed: the AI returned an empty plan. Please try again.");
  }

  res.status(200).json({
    success: true,
    data: {
      mode,
      note:
        mode === "weak_topics"
          ? "Based on your weakest topics in this course's quizzes."
          : "You have no weak topics in this course yet, so here is a light revision set from the course material.",
      weakTopics: weakTopics.map((t) => ({ topic: t.topic, percentage: t.percentage })),
      plan,
      generatedAt: new Date().toISOString(),
    },
  });
});

module.exports = { generateStudyPlan, sanitizePlan, sampleRevisionChunks };
