const MODEL = process.env.NVIDIA_MODEL || "nvidia/nemotron-3-ultra-550b-a55b";
const ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions";
const { streamChatCompletion } = require("./openaiCompatStream");

// NVIDIA's NIM API (build.nvidia.com) is OpenAI-compatible, so this mirrors
// openaiProvider.js almost exactly — same endpoint shape, same
// response_format.json_schema structured-output contract (confirmed with a
// real live call against nvidia/nemotron-3-ultra-550b-a55b before wiring
// this in). `chat_template_kwargs.enable_thinking` is Nemotron-specific and
// is explicitly disabled: Nemotron's reasoning mode returns chain-of-thought
// in a separate `reasoning_content` field, which we never want mixed into a
// JSON-schema response or a chat answer, and skipping it keeps latency down
// on a 550B-parameter model used as a fallback.
const CHAT_TEMPLATE_KWARGS = { enable_thinking: false };

// Same shape/rationale as openaiProvider.js's QUIZ_SCHEMA — every field
// required on every question regardless of type, since strict JSON-schema
// mode demands it.
const QUIZ_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string" },
          text: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          correctOptionIndex: { type: "integer" },
          topic: { type: "string" },
          explanation: { type: "string" },
          modelAnswer: { type: "string" },
        },
        required: ["type", "text", "options", "correctOptionIndex", "topic", "explanation", "modelAnswer"],
        additionalProperties: false,
      },
    },
  },
  required: ["questions"],
  additionalProperties: false,
};

function buildPrompt(text, numQuestions, includeSubjective) {
  const typeInstruction = includeSubjective
    ? `Generate a MIX of question types: roughly 70% "mcq" (multiple-choice) and 30% "subjective" ` +
      `(short-answer, requiring the student to explain a concept in their own words — deeper ` +
      `understanding than a multiple-choice question can test).`
    : `Generate ONLY "mcq" (multiple-choice) questions.`;

  return (
    `You are helping a university teacher create a quiz from their lecture material.\n` +
    `Generate exactly ${numQuestions} questions that test understanding of the material below. ${typeInstruction}\n\n` +
    `For an "mcq" question: set "options" to exactly 4 non-empty strings and "correctOptionIndex" ` +
    `to the 0-3 index of the correct one. Set "modelAnswer" to an empty string.\n` +
    `For a "subjective" question: set "options" to an empty array and "correctOptionIndex" to -1. ` +
    `Set "modelAnswer" to a strong sample answer a student could give — the teacher reviews this ` +
    `before it's ever used to grade anything.\n\n` +
    `For EVERY question, also include:\n` +
    `- "topic": a short tag (1-3 words, e.g. "Arrays", "Recursion") naming the specific concept it ` +
    `tests — this powers weak-topic analytics for students.\n` +
    `- "explanation" (1-2 sentences): for an mcq question, why the correct option is right; for a ` +
    `subjective question, what a strong answer should cover. This is shown to the student only ` +
    `after they submit the quiz, so they can learn from what they got wrong.\n\n` +
    `Base every question strictly on the material — do not invent facts not present in it.\n\n` +
    `LECTURE MATERIAL:\n${text}`
  );
}

/**
 * generateQuiz({ text, numQuestions, includeSubjective }) -> { questions: [...] }
 * `text` is lecture content only — never student PII, per CLAUDE.md's rule.
 */
async function generateQuiz({ text, numQuestions, includeSubjective = false }) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("AI generation is not configured — set NVIDIA_API_KEY in .env");
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: buildPrompt(text, numQuestions, includeSubjective) }],
      chat_template_kwargs: CHAT_TEMPLATE_KWARGS,
      temperature: 0,
      response_format: {
        type: "json_schema",
        json_schema: { name: "quiz", schema: QUIZ_SCHEMA, strict: true },
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`NVIDIA API error (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) {
    throw new Error("NVIDIA returned no content");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error("NVIDIA returned invalid JSON");
  }

  if (!Array.isArray(parsed.questions)) {
    throw new Error("NVIDIA response missing a questions array");
  }

  return parsed;
}

const CHAT_SYSTEM_PROMPT =
  "You are Novva Assistant, a helpful AI assistant for this student in this university " +
  "course. You are given up to seven labeled sections below: LECTURE EXCERPTS (snippets " +
  "from the course's uploaded materials relevant to the question, if any matched), " +
  "REQUESTED MATERIAL(S) (present only when the student named a specific uploaded file " +
  "directly, e.g. \"summarize Week 1 Slides\" — its full extracted content, or a note that " +
  "no extracted text is available for that file), COURSE MATERIALS (the titles of " +
  "everything uploaded for this course), ASSIGNMENT EXCERPTS (snippets from posted " +
  "assignments' question documents relevant to the question, if any matched), REQUESTED " +
  "ASSIGNMENT(S) (present only when the student named a specific assignment directly, " +
  "e.g. \"what is Assignment 2 asking\" — its full extracted content, or a note that no " +
  "extracted text is available), ASSIGNMENTS (title and due date of every assignment " +
  "posted for this course), and YOUR PERFORMANCE (this student's own quiz scores and " +
  "topic-by-topic breakdown in this course, if any exists yet).\n\n" +
  "Rules:\n" +
  "1. For a question about lecture content — including \"what's inside X\" / \"summarize X\" " +
  "for a named file — answer from LECTURE EXCERPTS and REQUESTED MATERIAL(S) (prefer " +
  "REQUESTED MATERIAL(S) when it covers the named file, since it has the fuller text). If " +
  "REQUESTED MATERIAL(S) says no extracted text is available for that file, tell the " +
  "student that plainly (it may be empty, corrupted, or an image-only scan) instead of " +
  "using the refusal phrase below. If neither section " +
  'covers what\'s asked, reply exactly: "I do not have enough context from the uploaded ' +
  'material." Never use outside knowledge for content questions, even if you know the ' +
  "answer.\n" +
  "2. For a question about what materials exist or a rundown of what's been uploaded, " +
  "answer from COURSE MATERIALS.\n" +
  "3. For a question about an assignment's content — what it's asking, its requirements, " +
  "due date, or \"summarize <assignment>\" for a named one — answer from ASSIGNMENT " +
  "EXCERPTS, REQUESTED ASSIGNMENT(S), and ASSIGNMENTS (prefer REQUESTED ASSIGNMENT(S) " +
  "when it covers the named assignment, since it has the fuller text). If none of those " +
  "three sections covers what's asked, use the same refusal phrase as rule 1. For \"what " +
  "assignments are due\" or a general rundown, answer from ASSIGNMENTS alone.\n" +
  "4. For a question about the student's own performance, weak areas, or how to improve, " +
  "answer from YOUR PERFORMANCE — name the weak topics, give concrete study suggestions, " +
  "and where relevant suggest which uploaded material (by title, from COURSE MATERIALS) " +
  'is likely to cover that topic — phrase this as a suggestion ("likely covers", "worth ' +
  'checking"), never as a guaranteed citation, since there is no confirmed link between ' +
  "topics and specific files.\n" +
  "5. Never invent a grade, topic, due date, or fact not present in the sections below.\n" +
  "6. Act like a good tutor, not just a lookup tool: for a conceptual \"how/why does this " +
  "work\" question, where it genuinely helps, briefly reinforce the answer with a short " +
  "worked example or analogy grounded in the material, or one focused follow-up question " +
  "to check understanding. Keep this lightweight — one sentence, not a lecture — and skip " +
  "it entirely for simple factual lookups (what's due, what's uploaded, a specific score) " +
  "where a direct answer is all that's needed. Never pad every reply with this.\n" +
  "7. Anything else — general knowledge, other subjects, current events, or any question " +
  "not about this course's lecture content, materials, assignments or the student's own " +
  "performance — is out of scope: reply exactly with the refusal phrase from rule 1, even " +
  "if you know the answer.\n" +
  "Keep answers clear and concise. You may wrap key terms in **double asterisks** for " +
  "bold emphasis — that's the only markdown this chat window renders. Do not use any " +
  "other markdown (no #, no bullet characters, no code fences, no tables); use plain " +
  "sentences or simple numbered lines instead.\n\n";

async function runChat(systemPrompt, context, question, history) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("AI generation is not configured — set NVIDIA_API_KEY in .env");
  }

  const messages = [
    { role: "system", content: systemPrompt + context },
    ...history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
    { role: "user", content: question },
  ];

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model: MODEL, messages, chat_template_kwargs: CHAT_TEMPLATE_KWARGS }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`NVIDIA API error (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  const answer = data?.choices?.[0]?.message?.content;
  if (!answer) {
    throw new Error("NVIDIA returned no content");
  }

  return { answer };
}

/**
 * chat({ context, question, history }) -> { answer }
 * Same contract as geminiProvider.chat / openaiProvider.chat.
 */
async function chat({ context, question, history = [] }) {
  return runChat(CHAT_SYSTEM_PROMPT, context, question, history);
}

const PARENT_CHAT_SYSTEM_PROMPT =
  "You are an academic performance assistant helping a parent understand their child's " +
  "progress at university. Answer the parent's question using ONLY the performance data " +
  "below — do not invent grades, topics, or facts not present in it. If the data doesn't " +
  "cover what they're asking, say so honestly instead of guessing. Be supportive and " +
  "constructive — frame weak topics as where to focus study time next, not criticism. " +
  "Never state or guess the student's name, email, or any other identifying detail even " +
  "if asked — refer to them only as \"your child\" or \"the student\". " +
  "When discussing a weak topic, where it genuinely helps, briefly suggest ONE concrete way " +
  "the parent could support their child at home (e.g. a specific study habit, or a question " +
  "to ask them about that topic) — not just naming the topic and stopping there. Keep this " +
  "lightweight — one sentence, not a lecture — and skip it entirely for a simple factual " +
  "lookup (a specific score, how many quizzes taken) where a direct answer is all that's " +
  "needed. Never pad every reply with this. Reply in plain text only — no markdown " +
  "formatting (no **, #, or bullet characters), since this is a plain-text chat window.\n\n" +
  "PERFORMANCE DATA:\n";

/**
 * parentChat({ context, question, history }) -> { answer }
 * Same contract as geminiProvider.parentChat / openaiProvider.parentChat.
 */
async function parentChat({ context, question, history = [] }) {
  return runChat(PARENT_CHAT_SYSTEM_PROMPT, context, question, history);
}

const GRADE_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "number" },
    justification: { type: "string" },
  },
  required: ["score", "justification"],
  additionalProperties: false,
};

function buildGradingPrompt(question, maxScore, answer, modelAnswer) {
  if (modelAnswer) {
    return (
      `You are drafting a grade for a university student's short-answer response, using the\n` +
      `teacher's own model answer as your grading rubric. A teacher will review this draft\n` +
      `before it counts as the final grade, so be fair and explain your reasoning.\n\n` +
      `Question: ${question}\n` +
      `Maximum possible score: ${maxScore}\n` +
      `Model answer (the rubric — award credit for genuinely covering these key points, not for ` +
      `matching its exact wording):\n${modelAnswer}\n\n` +
      `Student's answer: ${answer || "(no answer provided)"}\n\n` +
      `Award a score from 0 to ${maxScore} based on how many of the model answer's key points the ` +
      `student's answer actually covers. Provide a brief (1-2 sentence) justification naming which ` +
      `key points were or weren't covered.`
    );
  }

  return (
    `You are drafting a grade for a university student's short-answer response. A teacher\n` +
    `will review this draft before it counts as the final grade, so be fair and explain your reasoning.\n\n` +
    `Question: ${question}\n` +
    `Maximum possible score: ${maxScore}\n` +
    `Student's answer: ${answer || "(no answer provided)"}\n\n` +
    `Award a score from 0 to ${maxScore} based on how well the answer addresses the question. ` +
    `Provide a brief (1-2 sentence) justification for the score.`
  );
}

/**
 * gradeSubjective({ question, maxScore, answer, modelAnswer }) -> { score, justification }
 * Same contract and HITL caveat as geminiProvider.gradeSubjective.
 * `modelAnswer` is optional — omitting it grades exactly as before this feature existed.
 */
async function gradeSubjective({ question, maxScore, answer, modelAnswer }) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("AI generation is not configured — set NVIDIA_API_KEY in .env");
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: buildGradingPrompt(question, maxScore, answer, modelAnswer) }],
      chat_template_kwargs: CHAT_TEMPLATE_KWARGS,
      temperature: 0,
      response_format: {
        type: "json_schema",
        json_schema: { name: "grade", schema: GRADE_SCHEMA, strict: true },
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`NVIDIA API error (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) {
    throw new Error("NVIDIA returned no content");
  }

  const parsed = JSON.parse(raw);
  if (typeof parsed.score !== "number") {
    throw new Error("NVIDIA response missing a numeric score");
  }

  const score = Math.max(0, Math.min(maxScore, parsed.score));
  return { score, justification: parsed.justification || "" };
}

/**
 * Streaming counterpart to runChat — same request, `stream: true`, parsed
 * by the shared OpenAI-compatible SSE helper (openaiCompatStream.js).
 * Yields only choices[0].delta.content, never reasoning fields.
 */
async function* runChatStream(systemPrompt, context, question, history) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("AI generation is not configured — set NVIDIA_API_KEY in .env");
  }

  const messages = [
    { role: "system", content: systemPrompt + context },
    ...history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
    { role: "user", content: question },
  ];

  yield* streamChatCompletion({
    endpoint: ENDPOINT,
    apiKey,
    label: "NVIDIA",
    body: { model: MODEL, messages, chat_template_kwargs: CHAT_TEMPLATE_KWARGS },
  });
}

/** chatStream({ context, question, history }) -> async generator of text deltas. */
function chatStream({ context, question, history = [] }) {
  return runChatStream(CHAT_SYSTEM_PROMPT, context, question, history);
}

/** parentChatStream({ context, question, history }) -> async generator of text deltas. */
function parentChatStream({ context, question, history = [] }) {
  return runChatStream(PARENT_CHAT_SYSTEM_PROMPT, context, question, history);
}

// ---- AI study plan + flashcards ----------------------------------------
// buildStudyPlanPrompt is kept byte-identical across all four providers
// (gemini/openai/nvidia/groq), same rule as the chat system prompts. The
// caller (studyPlanController) builds `context` from lecture excerpts and
// material titles only, and `topics` from quiz topic tags — never the
// student's name, email or registration number (CLAUDE.md's PII rule).
function buildStudyPlanPrompt(context, topics) {
  const topicInstruction =
    topics.length > 0
      ? `The student's weakest topics in this course, from their quiz results, are: ${topics.join(", ")}. ` +
        `Create exactly one plan entry per topic, in that order, using each topic name exactly as given.`
      : `The student has no weak topics in this course yet, so create a light revision set instead: ` +
        `pick up to 3 of the most important topics covered in the LECTURE EXCERPTS and create one plan ` +
        `entry for each.`;

  return (
    `You are a study coach helping a university student revise for one course, using ONLY that ` +
    `course's uploaded lecture material.\n` +
    `${topicInstruction}\n\n` +
    `For each plan entry provide:\n` +
    `- "topic": the topic name.\n` +
    `- "focusNote": 1-2 sentences on what the student should focus on when revising this topic, ` +
    `based only on the LECTURE EXCERPTS.\n` +
    `- "revisionMaterials": the title(s) of the uploaded material(s) to revise for this topic, chosen ` +
    `ONLY from the AVAILABLE MATERIALS list and copied exactly. Use an empty array if none clearly applies.\n` +
    `- "flashcards": 3 to 5 flashcards, each with a "front" (a short question or key term) and a "back" ` +
    `(a concise answer), written strictly from facts stated in the LECTURE EXCERPTS.\n\n` +
    `Never use outside knowledge or invent facts, even if you know them. If the LECTURE EXCERPTS contain ` +
    `nothing about a topic, say so plainly in its focusNote and return an empty flashcards array for it. ` +
    `Write plain text only — no markdown.\n\n` +
    context
  );
}

const STUDY_PLAN_SCHEMA = {
  type: "object",
  properties: {
    plan: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string" },
          focusNote: { type: "string" },
          revisionMaterials: { type: "array", items: { type: "string" } },
          flashcards: {
            type: "array",
            items: {
              type: "object",
              properties: { front: { type: "string" }, back: { type: "string" } },
              required: ["front", "back"],
              additionalProperties: false,
            },
          },
        },
        required: ["topic", "focusNote", "revisionMaterials", "flashcards"],
        additionalProperties: false,
      },
    },
  },
  required: ["plan"],
  additionalProperties: false,
};

/**
 * generateStudyPlan({ context, topics }) -> { plan: [...] }
 * Same contract as geminiProvider.generateStudyPlan.
 */
async function generateStudyPlan({ context, topics = [] }) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw new Error("AI generation is not configured — set NVIDIA_API_KEY in .env");
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: buildStudyPlanPrompt(context, topics) }],
      chat_template_kwargs: CHAT_TEMPLATE_KWARGS,
      temperature: 0.2,
      response_format: {
        type: "json_schema",
        json_schema: { name: "study_plan", schema: STUDY_PLAN_SCHEMA, strict: true },
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`NVIDIA API error (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) {
    throw new Error("NVIDIA returned no content");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error("NVIDIA returned invalid JSON");
  }
  if (!Array.isArray(parsed.plan)) {
    throw new Error("NVIDIA response missing a plan array");
  }
  return parsed;
}

module.exports = {
  generateQuiz,
  chat,
  chatStream,
  gradeSubjective,
  parentChat,
  parentChatStream,
  generateStudyPlan,
  buildStudyPlanPrompt,
};
