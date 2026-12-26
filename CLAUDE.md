# Novva LMS — Project Context for Claude Code

This file is auto-loaded by Claude Code at the start of every session.
It captures the full design context from our SDS (Phase 2 document) so
you never have to re-explain the project from scratch.

---

## What This Project Is

**Novva LMS** — an AI-Powered Learning Management System for University of
Central Punjab, FYP Group S26SE010. Supervisor/Product Owner: Prof. Khizer Hayat.

Unlike a passive LMS, Novva integrates AI directly into the academic cycle:
- Teachers generate quizzes automatically from uploaded lecture files
- AI drafts subjective grades but a **teacher must approve every grade** (HITL)
- Students get a chatbot that answers **only** from their course material (RAG)
- Students get analytics identifying their weak topics

**Target:** reduce instructor assessment workload by 60% while keeping teachers
in full control of final grades.

---

## Tech Stack

- **Backend:** Node.js + Express.js (MVC pattern)
- **Frontend:** React.js + Vite + Tailwind CSS
- **Database:** MongoDB (Mongoose ODM) — Atlas in production
- **File Storage:** AWS S3 / Cloudinary (target); local disk (`backend/uploads/`) for
  now — vendor decision deliberately deferred, see Current Status (lecture materials,
  max 20MB, PDF/PPTX/DOCX/TXT/JPG/PNG/ZIP)
- **AI:** Google Gemini (primary, `AI_PROVIDER=gemini`) + OpenAI GPT-4o (swap-ready via
  `AI_PROVIDER=openai`), via RAG — see Current Status for `services/ai/`
- **Auth:** JWT (7-day expiry) + bcrypt (salt rounds: 10) + RBAC middleware

---

## Architecture — Layered N-Tier

```
Presentation (React+Tailwind) → Business Logic (Node+Express, MVC) → Data (MongoDB+S3)
                                         ↓
                          External AI Service Layer (OpenAI/Gemini)
```

Every protected request flows: **JWT verify (`protect`) → Role check (`authorize`) → Controller**.
Never let a controller run without both middlewares if the route needs auth.

---

## Roles & RBAC

Six roles: `admin`, `teacher`, `student`, `parent`, `registrar`, `hod` (Department Head). A student token must NEVER be able to reach a teacher or admin route, even if
otherwise valid. Enforce this at the middleware level (`authorize("admin")`, etc.), not inside
controllers. A `parent` account only ever sees data for the student(s) it's explicitly linked to
via `ParentLink` — never course/teacher/admin data. The two narrower roles (added post-backlog,
see "University-oriented item 5" further down) are deliberately NOT full-admin: `registrar` owns
terms/offerings/registration but never user management or fee/salary data; `hod` sees a
department-scoped report only for the one `Department` its `User.department` field names, never
another. (An `advisor` role existed briefly and was removed; see the note at the end of Current Status.)

---

## The Core AI Concepts — Do Not Violate These

### RAG (Retrieval-Augmented Generation)
Never call the LLM directly with a raw user question. Always:
1. Extract lecture text (`pdf-parse`)
2. Split into ~500-token overlapping chunks
3. Select the most relevant chunks for the query
4. Inject those chunks as context into the prompt
5. **Strict system prompt**: "Answer only from the provided context. If the
   answer is not in the context, reply: 'I do not have enough context from
   the uploaded material.'"

### HITL (Human-in-the-Loop) — non-negotiable
AI NEVER publishes a grade directly. Flow must always be:
`AI drafts score + justification → stored as pending → Teacher reviews →
Teacher approves/overrides → ONLY THEN is it the final grade.`
Do not build any "auto-publish AI grade" shortcut, even for testing.

### PII Stripping
Never include student names, emails, or registration numbers in text sent
to OpenAI/Gemini. Only academic content goes in the prompt.

---

## Database — 27 MongoDB Collections

`CourseOffering` also gained an embedded `schedule` array (see "University-oriented item 6"
further down) — not a new collection, so the count below is unchanged by it.

`Users, Courses, Terms, CourseOfferings, Enrollments, Materials, Quizzes, Questions, QuizAttempts,
Answers, ChatSessions, Messages, FeeChallans, FeeStructures, SalarySlips, ParentLinks,
ParentChatSessions, ParentMessages, Notifications, AttendanceSessions, AttendanceRecords,
Assignments, AssignmentSubmissions, Grades, Departments, Programs, Announcements`

**`Courses` is a pure catalog now** (title/code/description — no `teacher`); **`CourseOfferings`**
(course + term + teacher + sectionLabel) is the actual taught instance everything else attaches
to. `Enrollments`/`Materials`/`Quizzes`/`Assignments`/`AttendanceSessions`/`ChatSessions` all point
at a `CourseOffering` via their `courseOffering` field, not at `Course` directly — see the
"University-oriented Phase 1" entry further down for why.

`ParentLinks` (added for the parent-portal feature, post-backlog) maps a
`parent`-role User to a `student`-role User — same join-collection shape as
`Enrollments`, admin-managed, never an embedded array on `User`. `ParentChatSessions` +
`ParentMessages` mirror `ChatSessions`/`Messages`' shape for the parent-facing AI chatbot, kept
as separate collections (not reused) since a parent-chat session is keyed by parent+student (not
course) and its messages have no `sources` to cite. `Notifications` (post-backlog) backs the
in-app + email notification system, one document per (user, event). `AttendanceSessions` +
`AttendanceRecords` (post-backlog) back per-class-session attendance — same join-collection shape
as `Quiz`/`QuizAttempt`, a session then one record per enrolled student.

Key relationships:
- User (teacher) → many Courses
- Course → many Enrollments, Materials, Quizzes
- Material → many Quizzes (source)
- Quiz → many Questions, many QuizAttempts
- QuizAttempt → many Answers
- ChatSession → many Messages

Key indexes: `Users.email` (unique), `Enrollments(studentId+courseId)` (compound
unique), `QuizAttempts(quizId+studentId)` (unique — one attempt per student per quiz).

**User schema fields:** `name, email (unique, lowercase), passwordHash (select:false),
role (enum), isActive (default true), createdAt`. This already exists in
`backend/models/User.js` — follow the same pattern (methods on schema, hide
passwordHash via `toJSON` transform) for every new model.

---

## Product Backlog — 11 User Stories (47 points total)

| ID | Story | Epic | Points | Sprint |
|---|---|---|---|---|
| US-01 | Admin creates accounts, bcrypt + credential email | EP01 | 2 | 2 ✅ |
| US-02 | JWT login, role-based redirect | EP01 | 2 | 2 ✅ |
| US-03 | Admin creates courses, CSV bulk enrollment | EP02 | 3 | 3 ✅ |
| US-04 | Teacher uploads lecture files (PDF/PPTX, 20MB max) | EP03 | 3 | 3 ✅ |
| US-05 | Teacher generates AI quiz via RAG | EP04 | 8 | 4-5 ✅ |
| US-06 | Teacher reviews/approves AI grades (HITL) | EP05 | 5 | 6 ✅ |
| US-07 | Student uses context-aware AI chatbot | EP06 | 8 | 7 ✅ |
| US-08 | Student attempts timed quiz, 30s auto-save | EP06 | 5 | 7 ✅ |
| US-09 | Admin generates fee challan PDF | EP07 | 3 | 8 ✅ |
| US-10 | Admin generates salary slip PDF | EP07 | 3 | 8 ✅ |
| US-11 | Student views performance analytics | EP08 | 5 | 9 ✅ |

**✅ = already built and tested. The full 11-story, 47-point backlog is now complete.**

---

## Current Status (Full 47-point backlog complete — Sprints 1-9 all done)

**Verified end-to-end against a real local MongoDB (not mocked) and a real
browser (Playwright click-through, zero console errors), covering every
role (admin/teacher/student) and RBAC boundary (cross-teacher, non-enrolled
student, no-token, cross-student attempt tampering):**
- `backend/models/User.js`, `Course.js`, `Enrollment.js`, `Material.js`,
  `Quiz.js`, `Question.js` (now has `type: "mcq"|"subjective"` + `maxScore` + optional
  `topic` free-text tag, powering US-11's weak-topic analytics — blank on older
  questions, grouped under "Untagged" there),
  `QuizAttempt.js` (now has `maxScore` + `gradingComplete`), `Answer.js`
  (now has `textAnswer`, `gradeStatus`, `score`, `feedback`, `gradedBy`, `gradedAt`,
  `aiDraftScore`, `aiDraftJustification`),
  `ChatSession.js` (one continuous thread per student+course, unique pair, auto-created —
  no session-switching UI, matching QuizAttempt's start-or-resume pattern), `Message.js`
  (role: user/assistant, `sources: [Material]` for citation display), `FeeChallan.js`
  (auto-numbered `CH-<year>-<seq>`, `status: unpaid|paid`), `SalarySlip.js` (`netSalary`
  is a virtual derived from basicSalary+allowances-deductions, never stored, so it can't
  drift out of sync)
- `authController.js` (`login`, `getMe`, `createUser`), `courseController.js`
  (`createCourse`, `getCourses`, `getCourseById`, `bulkEnrollFromCSV`, `getEnrollments`),
  `materialController.js` (`uploadMaterial`, `getMaterials`, `downloadMaterial`, `deleteMaterial`),
  `quizController.js` (`createQuiz`, `generateQuizQuestions`, `getQuizzesForCourse`, `getQuizById`,
  `publishQuiz`, `startOrResumeAttempt`, `getAttemptsForQuiz`), `attemptController.js`
  (`autosaveAnswer`, `submitAttempt`), `gradingController.js` (`getPendingGrades`, `gradeAnswer`),
  `chatController.js` (`getMessages`, `sendMessage`), `feeChallanController.js` (`createFeeChallan`,
  `getFeeChallans`, `setFeeChallanStatus`, `downloadFeeChallanPdf`), `salarySlipController.js`
  (`createSalarySlip`, `getSalarySlips`, `downloadSalarySlipPdf`), `analyticsController.js`
  (`getMyAnalytics` — US-11, `GET /api/analytics/me`)
- `backend/utils/courseAccess.js` — shared `assertCourseAccess` / `assertCourseManager`
  RBAC helpers, reused by courses, materials, quizzes, AND grading
- `backend/utils/scoring.js` — `recomputeAttemptScore`, shared by `submitAttempt` and
  `gradeAnswer` so an attempt's score/maxScore/gradingComplete is always derived the same way
- `backend/middleware/authMiddleware.js` (`protect`), `rbacMiddleware.js` (`authorize`),
  `uploadMiddleware.js` (multer: disk storage for materials, memory storage for CSV)
- `backend/middleware/errorMiddleware.js` (now also maps Multer errors to 400),
  `backend/config/db.js` (graceful DB-down handling)
- `backend/scripts/seedAdmin.js` — bootstraps the first admin
- `frontend/src/pages/Login.jsx`, `AdminDashboard.jsx` + `AdminCourses.jsx` + `AdminUsers.jsx`
  + `AdminFeeChallans.jsx` + `AdminSalarySlips.jsx` (the "Fee Challans"/"Salary Slips" nav
  items that sat unused since Sprint 1 — create form + list + PDF download, paid/unpaid
  toggle for challans),
  `TeacherDashboard.jsx` + `TeacherCourses.jsx` (materials + quiz creation with a per-question
  MCQ/subjective type picker + optional free-text Topic tag, editable on both manually-created
  and AI-generated questions + publish/results) + `GradeApprovals.jsx` (the "Grade Approvals"
  nav item that sat unused since Sprint 1 — now lists every pending subjective answer across
  the teacher's courses with an inline score+feedback form),
  `StudentDashboard.jsx` + `StudentCourses.jsx` (materials + quiz list) + `ChatBot.jsx` (the
  "AI Chatbot" nav item that sat unused since Sprint 1 — course picker, message thread,
  source citations under grounded answers, optimistic send with a "Thinking…" state for
  Gemini's latency), `QuizAttempt.jsx` (dedicated timed quiz-taking screen: countdown,
  resume support, 30s autosave, auto-submit at zero, renders a textarea for subjective
  questions, shows "awaiting teacher review" when the score is still provisional),
  `MyResults.jsx` + `Analytics.jsx` (the "My Results"/"Analytics" nav items that sat unused
  since Sprint 1 — per-quiz score list with pending-review/percentage badges, and a
  per-topic breakdown with a weak-topics callout for anything scoring below 60%)
- `AdminOverview.jsx` / `TeacherOverview.jsx` / `StudentOverview.jsx` — the "Dashboard" nav
  item in all three role dashboards, previously the one remaining unwired placeholder (every
  other nav item was already live). Each is a landing page of stat cards + a short recent-items
  list + quick-link buttons (wired via an `onNavigate` prop that calls the parent dashboard's
  `setActiveNav`, so a click jumps straight to that section) built entirely from existing
  endpoints — no new backend routes needed. Admin sees student/teacher/course counts and unpaid
  challans; Teacher sees course/enrollment/quiz/pending-grade counts (enrollment and quiz counts
  are summed client-side per course via `Promise.all`, fine at this project's per-teacher course
  count); Student sees enrolled-course count, quiz average, and the same weak-topics callout as
  `Analytics.jsx`, reusing `getMyAnalytics()`.
- `AccountSettings.jsx` — self-service "Account Settings" nav item on all three dashboards
  (edit name, change password). Previously the only way to change a password was direct DB
  access — every account was fully admin-provisioned with no self-service path at all.
  `PUT /api/auth/me` (name only; email/role stay admin-managed via `userRoutes.js` for
  auditability) and `PUT /api/auth/me/password` (requires the current password, never a bare
  reset, so a hijacked session token alone can't lock the real owner out) both live in
  `authController.js` next to the existing `login`/`getMe`. Caught one real bug during
  live-testing: a wrong-current-password rejection was originally a 401, which collided with
  `api/axios.js`'s global "401 means invalid/expired session → force logout" interceptor —
  a fully-authenticated user submitting a wrong password was getting silently kicked to the
  login screen instead of seeing an inline error. Fixed by returning 400 instead (a wrong
  password is a validation failure of submitted data, not a session/auth failure).

**Outbound email (`backend/utils/sendEmail.js`) is now live-verified with a real SMTP provider
(Brevo).** It had silently never sent anything before this — `EMAIL_USER`/`EMAIL_PASS` were
blank, and `sendEmail()` is deliberately built to fall back to console-logging the email body
instead of throwing when unconfigured, so account-creation credential emails were only ever
printed to the backend terminal. Fixed a real transport bug in the process: `secure` was
hardcoded `true`, which only works for implicit-TLS port 465 — Brevo's relay
(`smtp-relay.brevo.com:587`) needs STARTTLS instead, so `secure` is now derived from the port
(`port === 465`). Getting an actual message to arrive also required verifying a sender identity
in Brevo's dashboard first (Senders, Domains & Dedicated IPs) — SMTP accepts and queues a send
from an unverified sender (`250 OK`) but then silently drops it before delivery, which looked
identical to a working send until confirmed by checking a real inbox. `EMAIL_FROM` is now the
verified sender. Credentials live only in the gitignored `backend/.env`, never in git history.

**Forgot-password is now built** — the "Forgot password?" link on `Login.jsx` was previously
dead text (no `onClick`, matching the pattern of every other dormant prototype element found
this session). `POST /api/auth/forgot-password` and `POST /api/auth/reset-password` are public
routes (no `protect`) in `authController.js`. Only a SHA-256 hash of the reset token is ever
stored on `User.passwordResetTokenHash` (mirrors `passwordHash`'s own philosophy) — the raw
token exists only in the emailed link, 1-hour expiry, single-use (cleared on success), so a DB
read alone can never forge a reset. `forgotPassword` always returns the same generic message
whether or not the email exists, same enumeration-safe principle as `login`'s `invalidCreds`.
Two new public pages, `ForgotPassword.jsx` and `ResetPassword.jsx` (the latter reads `?token=`
via `useSearchParams`), both public routes in `App.jsx` alongside `/login`. Verified end-to-end
including a real Brevo-delivered reset email and confirming the token is rejected on reuse.

**Parent portal, phase 1 (role + linking) is now built.** `parent` is a fourth role (User.role
enum + `createUser`'s validation array) — `authorize(...)` and `ProtectedRoute` were already
role-agnostic (rest-param / array-membership checks), so neither needed changing. A new
`ParentLink` collection (same shape as `Enrollment` — a join collection, not an embedded array,
for consistency) maps parent User → student User, admin-managed via `POST/GET /api/parent-links`
and `DELETE /api/parent-links/:id`, with `GET /api/parent-links/my-children` (parent-only)
feeding the child list. `AdminParentLinks.jsx` (new "Parent Links" nav item) lets an admin link
any parent account to any student account. Verified end-to-end via curl and Playwright, including
confirming the RBAC boundary actually holds — a parent token gets a 403 on both an admin-only
route and a student-only route (`/api/analytics/me`), not just a missing UI link.

**Phase 2 (parent-facing analytics) is now built.** `analyticsController.js`'s aggregation was
split into `computeAnalyticsForStudent(studentId)` (the pure logic, unchanged) and the thin
`getMyAnalytics` handler that calls it with `req.user._id` — this is the single place "a
student's analytics" is defined, reused rather than duplicated. `parentLinkController.js`'s new
`getChildAnalytics` (`GET /api/parent-links/:studentId/analytics`, parent-only) checks
`ParentLink.exists({parent, student})` BEFORE calling that same function — a parent can only
ever see analytics for a student they're explicitly linked to; confirmed both that a linked
child's data loads (byte-identical to that student's own `/api/analytics/me` response) and that
an unlinked student's ID gets a 403. `ParentDashboard.jsx` now renders the same three sections
students see (`MyResults.jsx` + `Analytics.jsx`'s content, merged into one parent-facing view) —
stat cards, a weak-topics callout, per-quiz results, per-topic breakdown — with a child-picker
tab strip when a parent has more than one linked student (verified against real multi-child data
a live user created via the admin UI mid-session, including the empty-state for a child with no
quiz history yet).

**Phase 3 (AI chatbot) completes the parent portal.** Two new collections mirror the
student-facing chat shape but are kept separate rather than overloading `ChatSession`/`Message`
— `ParentChatSession` (parent+student, not course, since this answers from overall academic
performance) and `ParentMessage` (no `sources` field — nothing to cite, since context is
analytics data, not documents). Both `geminiProvider.js` and `openaiProvider.js` gained a fourth
function, `parentChat`, alongside `generateQuiz`/`chat`/`gradeSubjective` — reusing the RAG
chatbot's `chat()` function directly would have been wrong here (its system prompt explicitly
says "extracted from the course's lecture materials", which doesn't describe analytics data), so
both providers' HTTP-request plumbing was factored into a shared `runChat(systemPrompt, ...)`
helper, with `chat` and `parentChat` each supplying their own prompt. The `parentChat` prompt
tells the AI to answer only from the supplied performance summary, be constructive about weak
topics, and — as defense-in-depth on top of the context itself never containing it —
never state the student's name or email even if asked, referring to them only as "your child".
`parentChatController.buildAnalyticsContext` builds that summary from
`computeAnalyticsForStudent` (topics, scores, recent results) with zero name/email in it,
consistent with CLAUDE.md's PII rule. `getMessages`/`sendMessage`
(`GET`/`POST /api/parent-links/:studentId/chat/messages`, parent-only) both check
`ParentLink.exists()` before touching any data — confirmed via curl that an unlinked student's
ID gets a 403 with no AI call ever made, and that a student-role token is rejected by RBAC before
even reaching the controller. `ParentDashboard.jsx` gained an "AI Assistant" nav item sharing the
same child-picker as the analytics view; verified end-to-end with a real live Gemini call — the
AI correctly answered from real quiz data, referred to the student only as "your child", and
handled a child with zero quiz history by honestly saying so rather than inventing an answer.
- `frontend/src/context/AuthContext.jsx`, `components/ProtectedRoute.jsx`,
  `components/DashboardShell.jsx` (nav is now interactively wired to each dashboard's sections)
- `frontend/src/api/axios.js`, `api/courses.js` (blob-based authenticated file download,
  since JWT is header-based — a plain `<a href>` can't carry it), `api/users.js`,
  `api/quizzes.js`, `api/chat.js`, `api/finance.js`, `api/analytics.js`

**Question.correctOptionIndex is `select: false`** — mirrors `User.passwordHash`'s pattern
exactly, so a student attempting a quiz can never read the answer key out of the API
response. Only explicitly `.select("+correctOptionIndex")` for the owning teacher/admin, or
server-side when grading. **The quiz time limit is enforced server-side** (in
`attemptController.autosaveAnswer`), not just by the frontend countdown — a determined
student can't bypass it via devtools.

**Quiz creation supports both manual and AI-generated paths into the same schema** — a
teacher can build questions directly in `TeacherCourses.jsx` (choosing MCQ or subjective
per question), or click "Generate with AI" to draft MCQ questions from an uploaded PDF
(US-05) into that same question-builder form for review/editing before anything is saved.
Neither path is more canonical than the other; AI generation is additive, not a replacement.

**US-06 (HITL AI grading) is fully built and live-verified.** When a quiz is submitted,
`attemptController.submitAttempt` responds to the student immediately (no added latency —
a real Gemini grading call takes ~20s), then drafts an AI grade for each subjective answer
in the background via `provider.gradeSubjective({question, maxScore, answer})`, storing
the result in `Answer.aiDraftScore`/`aiDraftJustification`. These fields are purely
informational: `Answer.score`/`feedback` (what actually counts toward the attempt's total,
per `recomputeAttemptScore`) are set ONLY when a Teacher saves a grade in Grade Approvals,
which pre-fills from the AI draft (shown with an "AI Suggested: X/Y" badge) but submits
whatever the Teacher actually has in the form — accepted as-is or edited. Confirmed live:
AI drafted 5/5 on a strong answer with an accurate justification, a Teacher then
deliberately overrode it to 4/5 with their own feedback, and the override (not the AI's
draft) became the final grade — proving the HITL boundary actually holds, not just that a
draft gets shown.

**File storage is local disk for now** (`backend/uploads/materials/`, served only via
an authenticated `GET /api/materials/:id/download` route — deliberately not a static
mount, since that would bypass `protect` and leak lecture material to anyone with the
URL). `Material.fileUrl` stores just the local filename today; the field is named to
survive a later swap to a real S3/Cloudinary URL without a migration.

**AI vendor decided: Gemini primary, OpenAI swap-ready.** `backend/services/ai/` is the
External AI Service Layer from CLAUDE.md's own architecture diagram — `index.js` picks
`geminiProvider.js` or `openaiProvider.js` based on the `AI_PROVIDER` env var (default
`gemini`), both implementing the identical `generateQuiz({text, numQuestions})`,
`chat({context, question, history})`, and `gradeSubjective({question, maxScore, answer})`
contracts via native `fetch` (no new HTTP-client dependency) with JSON-schema-enforced
structured output where the response needs to be reliably parseable (quiz generation,
grading — chat is free-text by design). Switching providers is an env var + restart,
never a code change. `backend/services/ragEngine.js` extracts PDF text (`pdf-parse` v2 —
its API is class-based, `new PDFParse({data: buffer}).getText()`, not the v1 function
export most docs/examples show) and chunks it. Quiz generation feeds the AI the full
extracted text (capped at 30,000 chars), since a lecture-PDF-sized document fits a modern
context window and the goal is coverage, not narrow relevance. The chatbot (US-07) is
different — a student's specific question genuinely needs relevance-ranked retrieval, so
`ragEngine.selectRelevantChunks(chunksWithSource, query, topK)` does real RAG step-3
selection: keyword/term-overlap scoring (no embeddings) since this project's local
MongoDB has no vector search index and a full embeddings pipeline (generate + store +
cosine-similarity) is a much bigger lift than this scale needs. Chunks scoring zero are
dropped rather than padded in, so a genuinely off-topic question yields zero context.

**Automatic AI-provider failover, post-backlog.** A third provider, `nvidiaProvider.js`
(NVIDIA's free NIM API, `nvidia/nemotron-3-ultra-550b-a55b` via
`https://integrate.api.nvidia.com/v1/chat/completions`), was added alongside Gemini/OpenAI —
confirmed live before wiring it in that the endpoint is genuinely OpenAI-compatible, including
the same `response_format: {type: "json_schema", ...}` structured-output contract quiz
generation and grading depend on, so `nvidiaProvider.js` mirrors `openaiProvider.js` almost
line-for-line. It explicitly sets `chat_template_kwargs: {enable_thinking: false}` — Nemotron's
reasoning mode returns chain-of-thought in a separate `reasoning_content` field, which must never
leak into a JSON-schema response or a chat answer, and skipping it keeps latency down on a
550B-parameter model used only as a fallback. `services/ai/index.js` changed from picking one
provider to an ordered **failover chain**: `AI_PROVIDER_CHAIN` (comma-separated, e.g.
`gemini,nvidia`) is tried left-to-right, and any failure — rate limit, server error, malformed
response — automatically moves to the next provider in the list, logging which provider actually
served each call. `AI_PROVIDER` (single provider) still works as a fallback default when
`AI_PROVIDER_CHAIN` is unset. Critically, **no controller changed** — every call site already
went through `getAIProvider()` returning an object with the same four methods, so the failover
logic lives entirely inside `index.js`; a controller has no way to know or care which provider in
the chain actually answered. Verified live with real calls to both providers: the normal path
(valid Gemini key) serves every one of `generateQuiz`/`chat` from Gemini with no fallback log
line; deliberately breaking `GEMINI_API_KEY` produces a real 400 from Gemini, which is caught and
logged, and NVIDIA Nemotron transparently serves the same request with a correct, well-formed
answer — confirmed via both a direct module-level test and the full HTTP
`POST /api/courses/:id/quizzes/generate` path end-to-end (extraction → AI call → parsed
questions), not just the isolated AI layer.

**US-07 (AI chatbot) is fully built and live-verified**, including real Gemini calls.
`POST /api/courses/:id/chat/messages` — RAG steps 1-5 per CLAUDE.md, end to end: extract
every PDF material in the course → chunk → select the top 5 relevant chunks for the
question → inject as context → strict system prompt ("answer only from context, else
reply exactly '[refusal]'"). **If no chunk scores above zero, the refusal is returned
without ever calling the AI** — correctness by construction, not by hoping the model
complies with an empty-context instruction. Confirmed live: an off-topic question got the
exact required refusal string instantly (no AI call, no latency); an in-context question
got an accurate answer grounded in the real PDF content, correctly citing which
Material(s) it drew from (`Message.sources`, shown in the UI). One conversation thread per
(student, course) — auto-created, no session list/switcher UI, matching `QuizAttempt`'s
start-or-resume pattern. The system prompt explicitly forbids markdown formatting (no
`**`, `#`, bullets) since this is a plain-text chat window, not a markdown renderer.

**The student chatbot is now "Novva Assistant" (renamed in the UI) — expanded beyond pure
lecture-content Q&A into course-scoped weak-area awareness + a materials list, post-backlog.**
`chatController.sendMessage` now builds three labeled context sections instead of one: LECTURE
EXCERPTS (unchanged — RAG-matched chunks), COURSE MATERIALS (every uploaded material's title,
always included, so "what's been uploaded?" works without a chunk needing to match), and YOUR
PERFORMANCE (`computeAnalyticsForStudent(studentId, {courseId})` — the same US-11 aggregation,
now course-scoped so a weak topic cited in one course's chat can't actually be from another
course's quizzes — formatted via the shared `utils/formatAnalyticsSummary.js`, also reused by
the parent chatbot). This required loosening the old zero-chunks-means-refuse gate: a "where am
I weak?" or "what's uploaded?" question is a legitimate, answerable question even when it
keyword-matches zero lecture chunks, so the code-level zero-cost refusal is now reserved for the
genuinely empty case (no chunks AND no materials AND no quiz history) — once *anything* exists to
ground on, the AI is trusted to route the right section to the right question, per its system
prompt's strict per-section rules (still refusing lecture-content questions the chunks don't
cover, verbatim — confirmed live with an off-topic astronomy question). Improvement suggestions
are explicitly hedged ("likely covers", "worth checking") rather than presented as guaranteed
citations, since there's no stored link between a `Question.topic` and a specific `Material` —
confirmed live that the model actually uses this hedged phrasing rather than overclaiming.
**Formerly a known minor imprecision, now fixed — see "AI-quality initiative, part 5" further
down.** `Message.sources` used to be set whenever any chunk scored non-zero relevance, even if the
AI's actual answer drew from COURSE MATERIALS or YOUR PERFORMANCE instead of that chunk. At the
time this was left unfixed because classifying which section the model actually drew from wasn't
cheaply knowable from response text alone — that stopped being true once real embeddings existed
for this project to lean on.

**Fixed a real gap caught by live user testing, post-backlog:** "what's inside Week 1 Slides?"
and "summarize Week 1 Slides" both hit the refusal, even though that material genuinely exists.
Root cause: `selectRelevantChunks` scores the question's words against each chunk's *body text* —
a plain title reference like "Week 1 Slides" is metadata, not vocabulary that necessarily appears
inside the file's own content, so it scored zero matching chunks and (correctly, per the
system prompt's own rule) the model refused rather than fabricate. Fixed with
`ragEngine.findMentionedMaterials(question, materials)` — scores the question's tokens against
each material's *title* instead (with light singular/plural normalization, since "slide" vs
"slides" would otherwise miss), and when a material is named directly, `chatController` pulls
its FULL extracted content into a new REQUESTED MATERIAL(S) context section (capped at 20,000
chars/material) rather than relying on the narrow top-5 relevance-matched excerpts. If a named
material genuinely has no extractable text (empty, corrupted, or an image-only scan with no text
layer), the assistant says so plainly instead of the generic refusal — confirmed live against a
real edge case: "Week 1 Slides" turned out to be a 40-byte placeholder stub from early testing
with no real content, and the fixed assistant correctly said so instead of either fabricating a
summary or giving the unhelpful generic refusal; a genuinely off-topic question ("What is the
capital of France?") still correctly refused verbatim; and summarizing a real content-bearing
PDF by name now works and is accurate.

**PPTX and DOCX are now fully readable, not just uploadable, post-backlog.** Previously
`uploadMiddleware` accepted all three formats (PDF/PPTX/DOCX, per US-04) but only PDF had any
text extraction — a PPTX or DOCX could be uploaded, listed, and downloaded, but every AI feature
silently ignored it. `ragEngine.js` gained `extractTextFromDocx` (via `mammoth`, pure JS, no
native deps) and `extractTextFromPptx` (no PPTX-specific library — a `.pptx` is just a zip of
per-slide XML, so `JSZip`, already a natural fit for Office Open XML formats, unzips it and a
plain regex pulls every `<a:t>` DrawingML text run out in slide order), plus a dispatcher
`extractText(filePath, fileType)` used everywhere a single format was hardcoded before:
`chatController.buildCourseChunks` (was PDF-only, now all three feed the chatbot's RAG/summary
features) and `quizController.generateQuizQuestions` (the old `fileType !== "pdf"` 400 rejection
is gone — AI quiz generation now works from any accepted format). The teacher's "Generate with
AI" material picker (`TeacherCourses.jsx`) was also still hardcoded to filter to PDF-only in two
places — a leftover from before this fix — now shows every uploaded material. Verified live
end-to-end with real (minimal but genuine) `.docx` and `.pptx` files: the chatbot accurately
summarized both by name with correct source attribution, and AI quiz generation produced
accurate, correctly answer-keyed MCQs directly from a real `.docx`'s content.

**Upload-time extraction check, post-backlog** — closes the exact class of bug that caused the
"Week 1 Slides" confusion above (a 40-byte stub sat in the DB unflagged for days before a
student's question exposed it). `materialController.uploadMaterial` now attempts
`ragEngine.extractText` immediately on upload and stores the result (or lack of one) as
`Material.textExtractionWarning` — never blocking the upload itself, since a human should decide
whether an image-heavy deck is still worth keeping, just surfacing the problem right away instead
of silently. Below 20 extracted characters counts as "no usable text" (low enough that a
legitimately terse real slide, e.g. a title-only slide, isn't false-flagged). The teacher sees
the warning immediately after upload AND as a persistent ⚠ badge (hover for the reason) next to
that material going forward — `getMaterials` already returns the full document, so no extra
endpoint was needed. Pre-existing materials uploaded before this field existed (including "Week 1
Slides" itself) are NOT retroactively checked — `textExtractionWarning` stays `null` for them
until re-uploaded, since a bulk backfill wasn't asked for. Verified live: a genuinely empty PDF
correctly warns, a real content-bearing DOCX correctly doesn't.

**Real file-type validation, post-backlog** — `uploadMiddleware`'s `fileFilter` only ever checked
the claimed extension string, so a renamed file (e.g. plain text saved as `something.pdf`) sailed
straight through it. `utils/verifyFileSignature.js` checks the actual bytes after upload, before
the file is ever attached to a course: PDF must start with the `%PDF` magic bytes; PPTX and DOCX
are both ZIP archives (Office Open XML) sharing the same outer magic bytes, so telling them apart
from an arbitrary renamed file — and from each other — needs looking inside the archive, not just
the first 4 bytes, which is why it reuses `JSZip` (already a dependency for PPTX extraction) to
confirm a DOCX actually contains `word/document.xml` and a PPTX actually contains a `ppt/`
structure. A mismatch deletes the already-written file (`fs.unlink`, best-effort, same pattern as
`deleteMaterial`) and rejects with a 400 before any `Material` row is ever created. Verified live
via both curl and the real browser upload form: a plain-text file renamed to `.pdf` is rejected,
a real PDF still succeeds, a real `.docx` renamed to `.pptx` is rejected (proving this checks
actual OOXML structure, not just "is it a zip"), and a genuinely correct `.docx` still succeeds.

**Notifications (in-app + email), post-backlog.** A new `Notification` collection (`user`, `type`,
`title`, `message`, `read`) backs `GET /api/notifications` (any authenticated role, always scoped
to self, latest 50 + unread count) and `PUT /api/notifications/:id/read` / `/read-all`. The shared
`utils/notify.js#notifyUsers` is the single place that creates a notification — the DB write is
awaited (fast, and it's what the list endpoint reads, so it must exist before the triggering
request returns), but email delivery is fire-and-forget, same principle as the AI grading draft in
`attemptController.submitAttempt`: a slow or failed SMTP call must never block or fail the action
that triggered the notification. Four triggers, each firing only on the meaningful transition, not
every write: `quizController.publishQuiz` notifies every enrolled student, but only on the
false→true publish transition (never on unpublish or a no-op toggle); `gradingController.gradeAnswer`
notifies the student, but only when `recomputeAttemptScore` flips `gradingComplete` from false to
true — a teacher grading one of several subjective answers on the same attempt doesn't spam the
student until the whole quiz is actually finished; `feeChallanController.createFeeChallan` and
`salarySlipController.createSalarySlip` (the latter a natural, symmetric extension of the same
pattern, not explicitly asked for but trivial given the shared helper) notify on creation.
`NotificationBell.jsx` lives inside `DashboardShell.jsx`'s header — a 🔔 with an unread-count badge,
30-second poll, click-outside-to-close, and a "mark all as read" action — so it's automatically
present for all four roles with no per-dashboard wiring. Verified live end-to-end for all four
trigger types with real data (including a real graded score and real challan amount showing up
correctly in the notification text), plus the read/read-all endpoints and the full bell UI
(badge appears, dropdown lists newest-first with accurate relative timestamps, clicking an unread
item clears its highlight and decrements the badge live) — caught and fixed a Vite stale-cache
issue mid-verification where the bell silently failed to render at all (same class of issue as
earlier in this session; cache-clear + restart resolved it, not a code bug).

**Replace-material, post-backlog** — closes the "re-uploading a corrected file creates a
duplicate" gap. `PUT /api/materials/:id/replace` (Admin or the owning course's Teacher) swaps a
material's underlying file in place — same `_id` — rather than a re-upload creating a second,
confusingly-similar `Material` row alongside the old one. Runs the exact same signature and
extraction checks as a fresh upload (`verifyFileSignature`, then `checkExtractability`) before
touching anything; the old file on disk is only deleted (`fs.unlink`, best-effort) after the new
one is safely attached to the record, so a rejected replacement (bad signature, wrong format)
never corrupts or loses the material that was already working. Because the `_id` never changes,
anything already keyed to it keeps working across the swap — confirmed live: uploaded a
40-byte-stub PDF, replaced it with a real content-bearing DOCX, and the chatbot immediately
summarized it correctly under its original title (`findMentionedMaterials` title-matching and
`Message.sources` citation both still resolve correctly), with zero new `Material` documents
created. Verified through both curl and the actual browser upload form's new "Replace" control.

**Attendance tracking is now built, post-backlog — a new epic beyond the original 47-point
backlog.** Teacher-marked, per-class-session (not self-check-in — matches this project's existing
HITL philosophy of the teacher holding authority, and avoids the integrity problems self-check-in
would introduce). Two new collections mirror the `Quiz`/`QuizAttempt` shape already established
rather than an embedded array: `AttendanceSession` (course, date, optional topic) and
`AttendanceRecord` (session, student, status — unique per `(session, student)`, same pattern as
`QuizAttempt`'s unique `(quiz, student)`). Creating a session (`POST /api/courses/:id/attendance`,
Admin/Teacher) auto-seeds a record for every currently enrolled student defaulted to **present**
— flipping the few exceptions is less total effort than checking off everyone who showed up, for
the common case where most students attend. `GET /api/courses/:id/attendance` always returns the
same `{ sessions, overall }` envelope regardless of role, with role-appropriate contents: a
Teacher/Admin gets every session's present/total headcount plus a course-wide average attendance
rate; a Student gets only their own status per session plus their own percentage (computed
server-side, one source of truth, same principle as `computeAnalyticsForStudent`).
`Assignments`/`AssignmentSubmissions` (post-backlog) back the Assignments epic — same
join-collection shape as `Quiz`/`QuizAttempt`, one assignment then one submission per student.
`PUT /api/attendance/sessions/:sessionId` bulk-updates every student's status in one call —
matching how a teacher actually works through a class list, not one request per student.
`TeacherCourses.jsx` gained a "New Session" + click-to-mark UI; `Attendance.jsx` is a new
"Attendance" nav item for students (course picker, stat cards, session history) with a
below-75%-attendance callout mirroring the weak-topics callout's styling. Verified end-to-end via
curl (including RBAC: a student blocked from creating sessions and from the teacher-only detail
endpoint) and Playwright (create a session, mark one student absent, confirm the course-wide
average updates live, confirm the student's own view shows the correct status and the low-
attendance warning correctly triggers against real data).

**US-05 is fully verified end-to-end, including a real live Gemini call.** RBAC,
validation, PDF extraction, the "not configured" graceful-failure path, AND a real
`GEMINI_API_KEY` generating actual questions from a real PDF were all tested (curl +
Playwright). The generated MCQs were accurate and correctly answer-keyed against the
source material. `POST /api/courses/:id/quizzes/generate` drafts questions into the same
shape `createQuiz` already expects and returns them WITHOUT saving — the teacher
reviews/edits in the same question-builder UI as manual creation (a "Generate with AI"
panel next to it) before anything is persisted, keeping the teacher in control the same
way HITL keeps them in control of grades.

**Gemini's free tier takes ~20-26 seconds per generation call in practice** — not a bug,
just a real latency characteristic worth knowing before assuming something hung. The
default model is `gemini-3.6-flash` (`gemini-2.0-flash`, an earlier guess, was already
retired by the time this was live-tested — Gemini's own error response named the
replacement). If a future model retirement breaks this again, it's a `GEMINI_MODEL` env
var change, not a code change.

**US-09/US-10 (fee challan / salary slip PDFs) are fully built and verified**, including
a real access-check bug caught by live testing: the RBAC check compared a populated
Mongoose ref (`challan.student` after `.populate()`) directly against a raw ObjectId,
which never matches — always falsy for anyone but an admin. Fixed by unwrapping `._id`
first (`challan.student._id || challan.student`, so the same helper works whether the
caller populated the field or not). PDFs are generated with `pdfkit` (pure JS, no
headless-browser dependency) and streamed through an authenticated route — never a
static mount — so only an admin or the owning student/employee can fetch one.
`backend/config/institution.js` reads the institution name/address/contact from env vars
with UCP as the default, so the PDF templates (the single most likely place to
accidentally hardcode "University of Central Punjab") stay swappable per the
white-label decision.

**US-11 (performance analytics) is now complete — the full 47-point backlog is done.**
`GET /api/analytics/me` (Student only) walks every one of the student's submitted
`QuizAttempt`s, cross-references each attempt's `Question`s/`Answer`s using the exact
same resolution rules as `utils/scoring.js`'s `recomputeAttemptScore` (MCQ always
resolved inline; a subjective question only contributes once a Teacher has set
`gradeStatus: "graded"`, so a topic's accuracy is never skewed by an answer still
awaiting HITL review), and returns three things: a per-quiz results list, a per-topic
points-earned/points-possible breakdown (grouped under "Untagged" for any question with
no topic tag — expected for every pre-existing quiz, since `Question.topic` is a new,
optional field), and an `overall.weakTopics` list (topics scoring below 60%, capped at 5)
that both `MyResults.jsx` ("My Results" nav item) and `Analytics.jsx` ("Analytics" nav
item) render — nav items that, like Grade Approvals/AI Chatbot/Fee Challans/Salary Slips
before them, sat unused since Sprint 1 until now. Live-verified via Playwright against
real submitted-quiz data (7 attempts, one real topic bucket) with zero console errors.

**Pre-existing, unrelated npm audit finding:** `qs` (transitive via `express`→`body-parser`)
has a moderate DoS advisory with no patched version published yet as of this writing —
confirmed present before any work in this session touched dependencies; `npm audit fix`
has nothing to apply. Not introduced by `pdf-parse`.

**Fixed a real bug, live-reported by the user: clicking a course card on the Teacher
Dashboard's Overview took two clicks to actually open that course, not one.** Root cause —
`TeacherOverview.jsx`'s `CourseCard` `onClick` and its "Open" button both only called
`onNavigate?.("My Courses")`, which just switches the Dashboard's active tab; it carries no
information about *which* course was clicked, so `TeacherCourses.jsx` always remounted fresh
on the all-courses grid regardless, requiring a second click on the grid to open the intended
course. Fixed by threading a course id through, not by changing what "My Courses" itself
shows: `TeacherDashboard.jsx` now holds `openCourseId` state and passes
`onOpenCourse={(courseId) => { setOpenCourseId(courseId); setActiveNav("My Courses"); }}`
to `TeacherOverview`, and `initialCourseId`/`onCourseOpened` to `TeacherCourses`.
`TeacherOverview.jsx`'s card `onClick` and "Open" button now call `onOpenCourse?.(c._id)`
instead of the bare tab switch. `TeacherCourses.jsx` gained a `useEffect` keyed on
`[initialCourseId, courses]` that, once both are available, finds the matching course and
calls the existing `openCourse(course)` function (the same one the grid's own click handler
already used), then clears the parent's pending state via `onCourseOpened?.()` so a later
plain "My Courses" nav click still correctly lands on the grid. `StudentOverview.jsx` was
checked for the same pattern and confirmed clean — its course rows aren't clickable at all,
only its "View All" button switches tabs, which is correct since that button really does mean
"show me everything." Verified live via Playwright as a teacher: both clicking a course
card directly and clicking its "Open" button now land on that exact course's Materials tab
in one click, with zero console errors.

---

## Design System (already in `frontend/tailwind.config.js` — reuse, don't reinvent)

| Token | Value |
|---|---|
| Primary (navy) | `#1F3864` |
| Secondary (blue) | `navy-light` `#2E75B6` |
| Page background | `bg-page` `#F4F6F9` |
| Primary text | `text-main` `#1a2332` |
| Muted text | `text-muted` `#64748b` |
| Border | `line` `#e2e8f0` |
| Success (icon/text) | `success` `#1E8449` |
| Student badge | bg `#FAEEDA` / text `#633806` |
| Teacher badge | bg `#E6F1FB` / text `#0C447C` |
| Success badge | bg `#EAF3DE` / text `#27500A` |
| Danger/weak | bg `#fdf0f0` / text `#A32D2D` |
| Font | Google Sans (bundled via `@fontsource-variable/google-sans`, OFL; replaced Inter) |
| Icons | Tabler Icons — `@tabler/icons-react`, never emoji |
| Border radius | `rounded-card` 8px, `rounded-input` 4px |
| Card shadow | `shadow-card` `0 1px 4px rgba(0,0,0,.07)`, `shadow-card-hover` `0 4px 20px rgba(0,0,0,.1)` |
| Sidebar width | 200px, dark navy, matches `DashboardShell.jsx` |

All 7 high-fidelity screen prototypes (Login, Admin/Teacher/Student Dashboard,
Quiz Attempt, AI Chatbot, Performance Analytics) were designed against this
exact system — match them pixel-for-pixel when building out each dashboard.
**As of the ground-up frontend redesign below, this is no longer aspirational —
every page in the app is now built directly from the real prototype HTML files
in `design-system/`, not a description of them.**

**Visual-polish pass, post-backlog — completes Sprint 9's originally-deferred "polish" item.**
Same layout and locked palette throughout, just elevated execution. Two additive tokens in
`tailwind.config.js` (`shadow-card`, `shadow-card-hover`) give cards a resting shadow instead of a
flat border, with a lift on hover for clickable ones. A new `frontend/src/components/ui/`
directory (`Badge`, `Button`, `Card`, `StatCard`, `EmptyState`, `LoadingState`, barrel-exported
from `ui/index.js`) replaces markup that was previously hand-duplicated per page — `StatCard` in
particular existed as a near-identical local copy in six different files
(Admin/Teacher/StudentOverview, `Analytics.jsx`, `ParentDashboard.jsx`, `Attendance.jsx`) before
being consolidated here. `Card` takes a `variant` prop (`default`/`danger`/`warning`/`success`)
for color rather than a `className` override — **a `className` conflicting with `Card`'s own
`bg-*`/`border-*` classes doesn't reliably win, since Tailwind's cascade order depends on where a
rule lands in the compiled stylesheet, not on class order in the attribute string**; this was a
real bug caught during the pass itself (a `danger` card briefly rendered white instead of red) and
is why `variant` exists instead of trusting the override. `DashboardShell.jsx` (wraps every
dashboard) and `Login.jsx` (first impression, standalone) were elevated directly. Two shared
keyframes (`fadeIn`, `slideDown`) live in `index.css` for error messages and the notification
dropdown. Verified after every batch via Playwright screenshots across all four roles with zero
console errors — including one real mid-pass bug caught by the dev server itself: a `*/` inside a
JS block comment (`bg-*/border-*`) prematurely closed the comment and broke the Babel parse,
fixed by rewording the comment. This pass covers the shared primitives, `DashboardShell`, `Login`,
both Overview pages families, `Analytics`, `Attendance`, `ParentDashboard`, `MyResults`,
`NotificationBell`, and `AccountSettings`.

**Visual-polish pass, batch 2 — completes the sweep.** Same primitives, same palette, applied to
every page batch 1 left untouched: `TeacherCourses.jsx` (materials/quiz-builder/attendance —
the largest page in the app), `StudentCourses.jsx`, `ChatBot.jsx` (Novva Assistant — chat bubbles
gained `shadow-sm` + a `fadeIn` entrance, matching the treatment `ParentChat` already had),
`QuizAttempt.jsx` (the timed quiz-taking screen), every admin CRUD screen (`AdminUsers.jsx`,
`AdminCourses.jsx`, `AdminFeeChallans.jsx`, `AdminSalarySlips.jsx`, `AdminParentLinks.jsx`,
`GradeApprovals.jsx`), and the two standalone auth pages `ForgotPassword.jsx`/`ResetPassword.jsx`
(now match `Login.jsx`'s radial-gradient background and card treatment instead of a plain white
page — they share its exact layout, so drift between the three would otherwise have stood out).
No behavior changes anywhere in this batch — same endpoints, same state logic, purely markup.
Verified via Playwright across all four roles (admin/teacher/student login flows through every
touched page, plus both standalone auth pages directly) with zero console errors. The full
frontend now uses the shared `ui/` primitives consistently — no page still carries the pre-polish
hand-rolled card/button/badge markup.

**Ground-up frontend redesign, post-backlog — built directly from `design-system/*.html`.**
The visual-polish passes above elevated execution within the *existing* hand-rolled markup; this
is a different kind of change. The user supplied 7 real static HTML/CSS prototype files
(`design-system/Login Page.html`, `Admin/Teacher/Student Dashboard.html`, `Quiz Attempt.html`,
`AI Chatbot.html`, `Performance Analytics.html`) — these turned out to be the exact 7 prototypes
this file has referenced since Sprint 1 as "match them pixel-for-pixel," never actually built that
way until now. Their `:root` CSS custom properties are the *same* brand (navy `#1F3864`, blue
`#2E75B6`, identical badge colors) just more precisely specified than what was previously encoded
in `tailwind.config.js` — `badge-red-bg`/`badge-red-text` were a close-but-different approximation
(`#FCEBEB`/`#791F1F` vs. the reference's actual `#fdf0f0`/`#A32D2D`) that this pass corrected.
Rebuilding from the real source, not a description of it, per Claude Code's own recreate-from-
source guidance.

Foundation: added `@tabler/icons-react` (the reference's icon library — the tree-shaken React
package, not the webfont CDN the static prototypes use) replacing every emoji icon app-wide; added
Inter via a real Google Fonts `<link>` in `index.html` (the font was already named in
`tailwind.config.js`'s `fontFamily.sans` but nothing had ever actually loaded the font file, so it
silently fell back to system fonts the whole time); added `text-main`/`text-muted`/`line` tokens
and a `rounded-input` (4px) radius token matching this file's own long-documented-but-never-wired
"4px inputs/buttons" row. Rebuilt `Badge` (pill shape), `Button`, `Card`, `StatCard` (44px icon
chip, tone-based color) to the reference's exact spec; added `IconButton`, `CourseCard`, and `Tabs`
as new shared primitives.

This pass changed real interaction patterns, not just colors, matching what the reference actually
does:
- **`TeacherCourses.jsx`** went from one long page with everything stacked (course list + inline
  materials/quizzes/attendance) to the reference's actual pattern: a `CourseCard` grid, click
  through to a full detail view with `Materials`/`Quizzes`/`Attendance`/`Results` as real `Tabs`
  (Attendance isn't in the reference — a post-backlog feature — but gets the same tab treatment
  for consistency). Materials tab gained genuine drag-and-drop (not just a file input). Results is
  now its own tab with a quiz-selector dropdown, matching the reference exactly, instead of an
  inline per-quiz-click panel.
- **`GradeApprovals.jsx`** moved to the reference's split view — a 300px selectable submission
  list beside a review panel — replacing the old stacked list-with-inline-forms.
- **`QuizAttempt.jsx`** became a dedicated full-screen quiz-taking experience with no
  `DashboardShell` sidebar during the quiz itself (matching the reference's own full-focus
  design) — one question at a time via a question-navigator sidebar (answered/current/unanswered
  dots, progress bar) instead of every question on one scrolling page, plus a submit-confirmation
  modal and an animated SVG score ring on the result screen (`stroke-dashoffset` transition, exact
  circumference math from the reference: `377 = 2·π·60`).
- **`ChatBot.jsx`** (Novva Assistant) gained the reference's course-switcher sidebar, a proper AI
  avatar with an online indicator, a disclaimer banner, suggested-question chips, and asymmetric
  message-bubble corners with source-citation pills. It also now genuinely renders the reference's
  light `**bold**` convention — `formatMessage()` builds real React nodes (never
  `dangerouslySetInnerHTML`, since a student's own typed message renders through the same bubble
  component) — which required updating all three AI providers' `CHAT_SYSTEM_PROMPT` (student chat
  only; `ParentChat`'s prompt is untouched, out of scope for this pass) to actually permit `**bold**`
  for key-term emphasis while still forbidding every other markdown construct.
- **`Analytics.jsx`** gained the reference's 196px course-filter sidebar and a hand-drawn SVG
  score-trend chart (grid lines, area fill, polyline, point labels — built as real SVG elements,
  the same conceptual approach as the reference's string-built version). `GET /api/analytics/me`
  gained an optional `?courseId=` query param threading into `computeAnalyticsForStudent`'s
  already-existing course-scoping (previously only used by the chatbot's course-scoped context) —
  this is what powers the new filter sidebar. The reference's weak-topic cards claim an
  "AI-generated" study tip; since there's no backend actually generating that text per-topic, the
  tip was replaced with an honest generic one instead of fabricating an AI-origin claim.
- Every remaining page (`StudentCourses`, `MyResults`, `ParentDashboard`, `Attendance`, all 5 admin
  CRUD screens, `AccountSettings`, `ForgotPassword`/`ResetPassword`, `NotificationBell`) got the
  same token/icon treatment for consistency, even though none of them have a dedicated reference
  screen — every remaining emoji icon became a Tabler icon, and every `text-gray-*`/`border-gray-*`/
  `bg-gray-*` class (visually close to the new tokens but not the same value) became
  `text-main`/`text-muted`/`line`/`bg-page`. `ForgotPassword.jsx`/`ResetPassword.jsx` also picked
  up `Login.jsx`'s exact input styling (`border-line`, `rounded-input`) and logo/icon treatment,
  since the three pages share one layout and any drift between them would show.

Verified after every batch via Playwright across all four roles with zero console errors,
including live functional passes: created and published a fresh 2-question quiz and attempted it
end-to-end as a student (question navigation, autosave, submit modal, animated result ring, HITL
pending-review banner all confirmed against real data); a real Gemini chat exchange that came back
with 12 genuine `<strong>` elements after the prompt change; course-filtered analytics confirmed
against real quiz-attempt data.

**Normalization pass, post-redesign — closes the alignment/symmetry gaps the redesign itself
left behind.** The ground-up redesign above deliberately scoped its last batch narrow (tokens and
icons only, not typography/layout) for the pages with no dedicated reference screen — a reasonable
scoping choice at the time, but it meant two heading systems ran side by side: reference-matched
pages used the prototype's card-title convention (`text-[13px] font-bold text-navy`), while the
swept-only pages (`AdminUsers`, `AdminCourses`, `AdminFeeChallans`, `AdminSalarySlips`,
`AdminParentLinks`, `MyResults`, `StudentCourses`, `Attendance`, `AccountSettings`) still carried
the pre-redesign `text-sm font-medium text-text-main`. This pass found and closed that gap plus
several smaller ones, in three batches:

1. **Heading scale + one `StatCard`.** Unified all 19 old-convention headings onto the reference
   scale. Folded `Analytics.jsx`'s separate `MetricCard` (built because the reference's Analytics
   stat cards have a trend badge the shared `StatCard` didn't support) into `StatCard` itself via
   a new optional `trend` prop — the reference actually specifies two *different* stat-card shapes
   across its own screens (horizontal on the dashboards, vertical-with-trend on Analytics), which
   this deliberately does NOT reproduce: one stat-card shape everywhere reads as more consistent
   in this app than matching two different reference layouts would. Caught a real bug before it
   shipped: a first attempt used a dynamically-built `text-[${hex}]` Tailwind arbitrary-value class
   for a per-card value color — Tailwind's JIT scans source text for literal class strings, so a
   runtime-interpolated class never makes it into the compiled CSS. Fixed to a plain inline
   `style={{color}}` (`StatCard`'s new `valueColor` prop).
2. **`Card` variant coverage.** Added an `info` variant (light-blue tint) so `TeacherCourses`' AI
   Quiz Generation panel — previously a hand-rolled div duplicating `Card`'s own
   bg/border/radius/shadow properties — goes through the shared component instead, and folded
   `Analytics`' "no weak topics" success banner into the existing `variant="success"` rather than a
   third hand-rolled green-tint div. Left the individual weak-topic cards (white bg + pink
   border/shadow, repeated in a grid) as their own thing rather than forcing them into a variant —
   that's a deliberate choice (a solid-red-tint card repeated many times in a grid reads as alarm
   fatigue), not drift.
3. **Two real "no functional reason to differ" gaps.** `ChatBot`'s course-switcher sidebar (220px)
   and `Analytics`' course-filter sidebar (196px) — the same conceptual "picker" pattern, two
   different widths — unified to 220px. More significantly: `Login.jsx`'s submit button turned out
   to be a raw hand-rolled `<button>` (its own navy-tinted shadow, its own spinner) that never went
   through the shared `Button` component, while `ForgotPassword`/`ResetPassword` approximated the
   same look via `Button` + `!important` padding/font overrides — meaning the one button style
   these three sibling pages are supposed to share in lockstep (documented as such earlier in this
   file) was actually implemented three different ways, with the shadow not even matching between
   them. Converted all three onto the shared `Button` component (`size="lg"` + the shadow as a
   plain `className` addition), removing the `!important` hack entirely. Also swept two remaining
   manual `className="px-3 py-1.5"` `Button` overrides to the `size="sm"` prop they should have
   used, and added explicit `<label>`s to every admin CRUD create-form field (`AdminUsers`,
   `AdminCourses`, `AdminFeeChallans`, `AdminSalarySlips`, `AdminParentLinks`) — these previously
   relied on placeholder text alone, a real accessibility gap (a placeholder disappears the moment
   a field is focused/filled) as well as a density inconsistency with the rest of the app's forms.

Re-examined a few other flagged "inconsistencies" during this pass and found they weren't real:
stat-card grids already used `gap-4` everywhere once (1) was done; the two `CourseCard` grids
(`TeacherOverview`, `TeacherCourses`) already matched each other exactly; the weak-topics grid's
smaller `minmax(240px)` floor is warranted by its genuinely smaller card content, not drift — worth
recording so a future pass doesn't "fix" something that was actually already correct.

Verified after every batch via Playwright across all four roles (every nav item on every
dashboard, every `TeacherCourses` tab, a real end-to-end create-user action, a real end-to-end
login landing on `/student`) with zero console errors.

**Assignments, post-backlog — a new epic beyond the original 47-point backlog and beyond
Attendance.** File-based, deadline-driven, HITL-graded — the one major content type the original
backlog never covered (Quizzes are auto-scored/HITL-subjective, Materials are read-only; nothing
previously modeled "teacher posts a document with a deadline, student uploads a response").

Two new collections, both scoped exactly like their closest existing analogue: `Assignment`
(course, title, description, dueDate, maxScore, plus the same fileName/fileUrl/fileType/fileSize/
textExtractionWarning shape as `Material`, since the question document goes through the identical
signature-verification + extraction-check pipeline) and `AssignmentSubmission` (assignment,
student, the same file fields, `submittedAt`, `isLate`, and — mirroring `Answer`'s HITL fields
exactly — `gradeStatus`/`score`/`feedback`/`aiDraftScore`/`aiDraftJustification`/`gradedBy`/
`gradedAt`, unique per `(assignment, student)` same as `QuizAttempt`'s unique `(quiz, student)`).
`backend/utils/checkExtractability.js` is a new small extraction, factored out of
`materialController.js` (previously private to it) since Assignments needed the identical check
for both the question doc and every submission — no behavior change to Materials, pure dedup.

**No hard cutoff at the deadline** — a submission after `dueDate` is still accepted, only flagged.
`isLate` is computed once at submit time (`submittedAt > assignment.dueDate`) and stored, not
recomputed on every read, since the deadline it was measured against is a fixed historical fact.
The frontend surfaces this as a flipped action button rather than hiding anything: before the
deadline the student sees "Submit", after it the exact same control reads "Submit Late" — the
question document and the ability to respond are never removed, only the label changes, so a
teacher always sees an accurate on-time/late record instead of losing late submissions entirely.
Resubmission is allowed any time before grading (replaces the file in place, same `_id`, same
pattern as `replaceMaterial`) and is locked the moment a Teacher grades it — once HITL has acted,
that decision is final, matching this project's grading philosophy everywhere else.

**HITL grading reuses the existing AI contract with zero new provider methods.**
`assignmentController.draftAssignmentGradeInBackground` mirrors
`attemptController.draftGradeInBackground` move for move: fires after the HTTP response is
already sent (a real Gemini call is ~20s; nothing about submitting an assignment should make a
student wait for it), extracts both the question document's and the submission's text, and calls
the same `provider.gradeSubjective({ question, maxScore, answer })` every subjective quiz answer
already uses — "grade this free text against this prompt, out of this max score" was already
exactly the right shape. The draft lands in `aiDraftScore`/`aiDraftJustification` only; a Teacher's
own submission on `PUT /api/assignments/submissions/:id` (pre-filled from the draft, editable or
overridable) is the only thing that ever becomes the real grade — confirmed live exactly the same
way US-06 originally was: the AI drafted 10/10 with a real justification quoting the student's
actual submitted text, and a Teacher then deliberately overrode it to 9/10, and the override (not
the draft) is what persisted and is what the student sees.

**Novva Assistant reads assignments too**, extending `chatController.sendMessage`'s existing
context-section pattern rather than bolting on something separate: `buildAssignmentChunks`
chunks every assignment's question document exactly like `buildCourseChunks` does for materials,
but tags each chunk `assignmentId`/`assignmentTitle` instead of `materialId`/`materialTitle` and
is deliberately kept out of `sourceMaterialIds` — `Message.sources` is `ref: "Material"` only, so
pushing an Assignment's `_id` there would silently fail to resolve on `.populate()`. Three new
context sections mirror the materials ones exactly: ASSIGNMENT EXCERPTS (keyword-relevance
matched, like LECTURE EXCERPTS), REQUESTED ASSIGNMENT(S) (full text when a student names one
directly — "what is Assignment 2 asking" — reusing `ragEngine.findMentionedMaterials` as-is,
since it only needs `.title`/`._id` and doesn't care which Mongoose model those came from), and
ASSIGNMENTS (title + due date, always included, for "what's due" questions). The zero-cost
refusal gate was widened accordingly (now also checks `hasAssignmentExcerpts` /
`hasRequestedAssignment` / `hasAssignments` before ever giving up). All three AI providers'
`CHAT_SYSTEM_PROMPT` (`gemini`/`openai`/`nvidia`, kept byte-identical to each other exactly as
before) gained a new rule 3 for assignment-content questions, renumbering the old rules 3/4 to
4/5. Confirmed live: a real Gemini call asked "what assignments are due... and what is the
On-Time Test Assignment asking me to do" came back with an accurate due-date list AND a direct
quote pulled from that assignment's actual uploaded PDF content — grounded, not fabricated.

New nav surface is a tab, not a new page — `TeacherCourses.jsx` gained "Assignments" alongside
Materials/Quizzes/Attendance/Results (post form + a roster view listing every submission with an
on-time/late badge, a "not submitted" chip list built from the same enrolled-roster-visibility
principle as Attendance's auto-seeding, and the AI-prefilled grade form). `StudentCourses.jsx`
originally didn't use a tab bar at all (it stacked Materials/Quizzes as plain cards), so
Assignments was first added as a third stacked card in that shape — **later rebuilt** (see below)
onto the same `Tabs` pattern as `TeacherCourses.jsx` for consistency. Verified end-to-end via
Playwright: an on-time and a past-due submission both correctly flagged, the teacher's roster
showing both the submission and the one still-missing student, AI-draft-then-override grading,
and the chatbot exchange above — zero console errors throughout.

**`StudentCourses.jsx` unified onto the same tabbed course-detail pattern as `TeacherCourses.jsx`,
post-Assignments.** Caught via user review, not self-flagged: Teacher's course detail
(Materials/Assignments/Quizzes/Attendance/Results) uses a real `Tabs` component because it was
rebuilt from the design-system reference during the ground-up redesign; Student's course detail
had no such reference screen and stayed on its original stacked-card layout, which only kept
growing every time a section was added — most recently Assignments' third card. Rebuilt onto the
same `CourseCard` grid → detail view → `Tabs` (Materials/Assignments/Quizzes) pattern, same
back-button and course-header treatment, no behavior change to any section itself.

**Fixed a real visual regression from the normalization pass, also caught via user review:**
Analytics.jsx's "no weak topics" success banner was converted from a hand-rolled solid
`border-[1.5px] border-[#b7dca0]` onto `Card`'s shared `variant="success"` — whose border was
`border-badge-green-text/20`, a dark green diluted to 20% opacity over its own pale-green
background, which reads as almost no outline at all (technically present, visually gone). Same
weakness existed in `danger`/`warning`. Fixed by using solid pastel border colors instead of
translucent text-color cuts, matched to tones already proven visible elsewhere for the same
meaning (Analytics.jsx's individual weak-topic cards use this exact pink for "danger") — this also
sharpened the Attendance/StudentOverview/ParentDashboard low-attendance and weak-topic callouts,
which share the same component and had the same underlying flaw, even though they weren't part of
the normalization pass itself.

**Upload pipeline extended to JPG, PNG, and ZIP, on top of PDF/PPTX/DOCX** — covers a photographed
handwritten answer or a code-submission archive, the two concrete cases that prompted this.
`uploadMiddleware.ALLOWED_MATERIAL_EXTENSIONS` now includes all six; `verifyFileSignature.js`
gained real magic-byte checks for each (JPEG `FF D8 FF`, PNG's 8-byte signature, and a plain ZIP's
`PK\x03\x04` header) — a plain ZIP is accepted on signature alone, deliberately NOT held to
DOCX/PPTX's stricter internal-structure check, since it's meant to hold arbitrary content, not a
specific document type. `Material`/`Assignment`/`AssignmentSubmission`'s `fileType` enums all
extended to match. Text extraction is intentionally NOT attempted for these three —
`ragEngine.extractText` throws a clear, expected "not supported" error for them, which every
existing caller already treats as non-fatal (`checkExtractability` turns it into a plain warning
badge, `buildCourseChunks`/`buildAssignmentChunks` just skip the file) — the exact same tolerant
handling an image-only PDF scan already got, not a new code path. Verified live: a JPG material
upload succeeds and correctly shows the "no readable text" warning badge with an accurate
message; a plain-text file renamed to `.jpg` is correctly rejected by the new signature check; a
ZIP-based assignment question and a PNG student submission both upload and flow through
submission/grading normally.

**TXT added as a sixth-then-seventh upload type, with genuine text extraction (not just another
"no usable text" type like JPG/PNG/ZIP).** Unlike images or archives, plain text needs no parsing
at all — `ragEngine.extractTextFromTxt` is a direct UTF-8 read, so a `.txt` material, assignment
question, or submission genuinely feeds the RAG chatbot, quiz generation, and AI grading, same as
a PDF/DOCX/PPTX would. Since TXT has no fixed magic bytes to check, `verifyFileSignature.js`
verifies it a different way: samples the first 8KB and rejects if it contains a null byte — genuine
ASCII/UTF-8 text essentially never does, while every common binary format does within that range,
a lightweight heuristic rather than a full encoding validator. Verified live: a real `.txt` file
uploads with no extraction warning (unlike an image), a real Gemini chat question was answered
correctly grounded in that file's actual content, and a binary file renamed to `.txt` was
correctly rejected by the new null-byte check.

**The whole frontend is now genuinely mobile-responsive, post-backlog.** Before this pass there
were zero media-query breakpoints anywhere in the app — confirmed by screenshotting at a 390px
phone width: `DashboardShell`'s fixed 200px sidebar alone ate over half the screen, and every
multi-column form/grid inside squeezed into unreadable slivers (e.g. Manage Users' 3-column
Create User form, or a 4-across `StatCard` row clipping both the numbers and labels).

`DashboardShell.jsx` is the one fix that mattered most, since it wraps every single page: the
sidebar is now an off-canvas drawer below Tailwind's `lg` breakpoint (fixed position,
`-translate-x-full` when closed, a semi-transparent backdrop that closes it on tap, picking a
nav item auto-closes it) with a hamburger button in the header, and is completely unchanged —
same fixed 200px column, no drawer logic at all — at `lg` and up (confirmed pixel-identical to
the pre-change desktop screenshot). The header's user-name/role text hides below `sm` to leave
room for the page title, keeping just the avatar.

Every fixed `grid-cols-N` layout across the page files (stat-card rows, "Create X" forms, the
Admin/Teacher/Student Overview two-panel sections, the quiz-builder's option grid) got a
responsive variant — 4-item stat rows become `grid-cols-2 sm:grid-cols-4` (a clean 2×2 on a
phone), most forms and side-by-side content panels become `grid-cols-1 sm:grid-cols-N` or
`grid-cols-1 lg:grid-cols-N` (fully stacked until there's room), chosen per case by what the grid
actually holds rather than one blanket rule.

The fixed-width split-view pages needed individual treatment, not just a grid tweak:
`Analytics.jsx`'s 220px course-filter sidebar and `ChatBot.jsx`'s 220px course-switcher both
go full-width and stack above the main content below `lg` (capped at a 280px scrollable height on
mobile so a long course list doesn't push the actual content/chat far down the page).
`GradeApprovals.jsx`'s `grid-cols-[300px_1fr]` split view stacks the same way, with the
submission list capped at 300px on mobile. `QuizAttempt.jsx`'s 240px question-navigator sidebar
is simply hidden below `lg` rather than given new drawer-toggle logic — a timed, high-stakes quiz
screen is exactly the wrong place to introduce a new interactive element that could misbehave
under time pressure, and the existing "Question X of Y" label plus Previous/Next buttons already
cover linear navigation on a phone.

Caught one more real gap via an actual mobile screenshot, not by inspection: the shared `Tabs`
component (`Materials`/`Assignments`/`Quizzes`/`Attendance`/`Results` on `TeacherCourses.jsx`,
also used by `StudentCourses.jsx`) had no overflow handling at all — on a narrow screen the tab
bar just clipped mid-word ("Attendanc[e]") with the remaining tabs pushed fully off-screen and
unreachable. Fixed with a single `overflow-x-auto` on the tab row (the buttons already had
`whitespace-nowrap`), so a too-wide tab bar now scrolls horizontally instead of clipping —
confirmed the previously-unreachable "Results" tab is now reachable by scrolling.

Verified via Playwright at a 390px phone width across all three roles and every touched page
(including a real Gemini chatbot exchange grounded in uploaded material, and the quiz-taking
flow) — zero horizontal page overflow anywhere, zero console errors — and re-verified at the
original 1280px desktop width to confirm pixel-identical behavior to before this pass.

**University-oriented Phase 1 — the Course/CourseOffering split + Term, post-backlog.** The start
of a second, larger phase beyond the original 47-point backlog (see
`docs/university-oriented-lms-roadmap.md` for the full planning discussion this executes on).
Previously `Course` was one flat object — a single `teacher` field, no notion of when it was
taught — meaning the same course taught by two teachers, or across two different terms, was a
data-modeling contradiction. This was flagged in that roadmap doc as the **highest-risk** item on
the list specifically because it required rewriting the RBAC gate (`assertCourseAccess`/
`assertCourseManager`, used by nearly every route in the app) — not because it was conceptually
hard.

Two new collections: `Term` (an academic calendar anchor — name, date range, `isActive`) and
`CourseOffering` (`course` + `term` + `teacher` + `sectionLabel` — the actual taught instance,
"CS201, Section A, Fall 2026, taught by Dr. Khan"). `Course` itself is now a pure catalog
entry — title/code/description only, `teacher` removed entirely. Every collection that used to
point at `Course` (`Enrollment`, `Material`, `Quiz`, `Assignment`, `AttendanceSession`,
`ChatSession`) now points at `CourseOffering` instead via a renamed `courseOffering` field —
enrollment, materials, quizzes, assignments, attendance, and chat are all inherently
offering-level concepts (a real registration is into a specific section/term, not "the course" in
the abstract).

**Deliberately minimal API/frontend churn**, despite the model-layer rewrite being real and
thorough: `GET /api/courses` (used everywhere as "my courses," role-scoped exactly as before)
now returns `CourseOffering`s, but flattened server-side
(`offeringController.js#flattenOffering`) back into the exact shape a plain `Course` used to
have — `title`/`code`/`teacher` still directly on the object, `_id` still the id every
sub-resource (materials/quizzes/assignments/attendance/chat) already expects. Every existing
frontend page that reads `course.title`/`course.teacher` off that list — `TeacherCourses`,
`StudentCourses`, `ChatBot`, `Analytics`, `Attendance`, `GradeApprovals`, all three Overview
pages — needed **zero changes**. Only `AdminCourses.jsx` (which now manages the real
catalog/term/offering split directly) and `api/courses.js` (new `listCatalogCourses`/
`listTerms`/`createTerm`/`createOffering` functions) changed on the frontend. New endpoints:
`POST/GET /api/terms`, `POST /api/offerings`, `GET /api/courses/catalog` — the last one
registered before the `/:id` wildcard route specifically so `"catalog"` itself is never captured
as an `:id` value.

Admin's "Create Course" workflow is now genuinely two steps instead of one, and that's a
deliberate, correct UX change, not an oversight: **Academic Terms** → **Course Catalog** (title/
code/description, no teacher) → **Course Offerings** (assign a catalog course to a teacher for a
term) — matching how a real university actually works, where a course exists independent of who
teaches it or when.

**Existing data was wiped and reseeded fresh** (both local dev Mongo and the Render/Atlas demo
database) rather than migrated in place — a deliberate choice, since everything in both
databases was test/seed data from this project's own verification passes, not anything real; a
careful backward-migration script would have been strictly more risk for data that didn't need
to survive. Reseeded: one "Fall 2026" `Term`, three catalog courses (CS201/DB101/OOP231), three
`CourseOffering`s (Dr. Khan teaching CS201+DB101, Prof. Malik teaching OOP231), and enrollments
for the three main demo student accounts across all three. Caught and fixed a real migration
gotcha in the process: the OLD unique index on `Enrollment`/`ChatSession` (`student_1_course_1`)
was still on the collection after the field rename to `courseOffering` — `deleteMany` clears
documents, not indexes, so every fresh document had `course: undefined`, colliding on that stale
index for any student enrolled in more than one offering. Fixed by explicitly dropping those
indexes before reseeding (the real app recreates the correct ones on `courseOffering` via
Mongoose's `autoIndex`).

Verified end-to-end via Playwright across all three roles (admin creating a term/catalog
course/offering through the real UI, a teacher's "My Courses" correctly showing only her own two
offerings — confirmed a cross-teacher colleague's third offering is correctly absent, materials
upload and quiz creation both working through the new offering-scoped routes, a student seeing
all three enrolled offerings, the chatbot and analytics pages loading cleanly) with zero console
errors, **plus the RBAC boundary this migration was riskiest for, tested directly via the API**:
a teacher who doesn't teach a given offering gets 403 on both its roster (`assertCourseManager`)
and its materials (`assertCourseAccess`), and an unauthenticated request gets 401 — confirming the
rewritten gate actually holds, not just that the happy path works.

**University-oriented Phase 2 — GPA / transcripts, post-backlog.** Item 4 from
`docs/university-oriented-lms-roadmap.md`, the direct payoff of Phase 1: `Term` and
`CourseOffering` existed structurally but changed nothing visible yet — this is what makes that
split actually matter to a student or teacher looking at the screen.

`Course` gained `creditHours` (required, default 3) — the one additive field Phase 1 deliberately
deferred, since it wasn't needed for the structural split itself. A GPA needs a fixed grading
scale to map a percentage onto: `utils/gradeScale.js` implements the standard 4.0-scale table
(A=4.0 down to F=0.0, in the usual 90/80/70/60 bands), pure and stateless, not configurable
per-institution in this pass.

**New `Grade` model, one per (student, courseOffering) — same HITL shape this project already
uses everywhere else** (`Answer`'s `aiDraftScore` vs `score`, `AssignmentSubmission`'s same
pair): a system-computed draft the teacher reviews, and a separately-finalized value that's the
only thing a transcript ever reads. The "system" here is a deterministic percentage aggregation
(`transcriptController.computeOfferingPercentage`) — no AI call, no cost, no latency, recomputed
fresh on every read rather than cached. It sums every **fully-settled** quiz attempt
(`submittedAt` set AND `gradingComplete: true`) and graded assignment submission
(`gradeStatus: "graded"`) for that student in that offering into one earned/possible points
total — deliberately excluding anything still mid-HITL-review, so a computed draft never reflects
a grade that could still change underneath it. `GET /api/courses/:id/grades` (Admin/owning
Teacher only, same as the enrollment roster) returns this draft for every enrolled student
alongside whatever's already finalized; `PUT /api/courses/:id/grades/:studentId` is the actual
finalize/override step — the frontend pre-fills from the computed draft, but whatever percentage
the Teacher submits becomes the final grade, accepted as-is or overridden, exactly the same
boundary as `gradingController.gradeAnswer`.

`GET /api/transcript/me` (Student only, new `transcriptRoutes.js`) reads ONLY finalized `Grade`
documents — never the computed draft, same HITL principle as everywhere else: a student sees the
teacher's decision, not the system's guess. Groups every finalized grade by `Term`, computes a
credit-hour-weighted GPA per term and cumulative across all terms. New "Transcript" nav item for
students (`Transcript.jsx`) — a Cumulative GPA / Total Credit Hours stat row, then one card per
term with a course/credit-hours/grade/percentage table. `TeacherCourses.jsx` gained a matching
"Grades" tab alongside Materials/Assignments/Quizzes/Attendance/Results, showing the same roster
with an editable finalize-percentage input per student.

Caught one real data gotcha specific to this addition: the three catalog courses reseeded during
Phase 1 predate the new `creditHours` field entirely (created via a plain object literal, not
through the real `Course` model), so they were simply missing it — not defaulting to anything,
since Mongoose's schema default only applies on `.create()`/`.save()` of a NEW document, never
retroactively to documents already in the collection. Backfilled with a direct `updateMany` on
both the local dev DB and the Render/Atlas demo DB (`{ creditHours: { $exists: false } }` →
`{ $set: { creditHours: 3 } }`), rather than re-running the whole reseed a second time.

Verified end-to-end via Playwright: a teacher finalizing a student's grade at 85% in `Grades`
correctly shows `B (85%)`; that same student's `Transcript` page correctly shows it under "Fall
2026" with a term GPA of 3.00 (B → 3.0 grade points × 3 credit hours ÷ 3 credit hours) and a
matching cumulative GPA — the actual GPA math confirmed correct, not just that the page renders.
Zero console errors throughout.

**University-oriented Phase 3 — self-service registration, post-backlog.** Item 3 from
`docs/university-oriented-lms-roadmap.md`, the item flagged in that doc as having a real
technical blocker: seat-capacity races under concurrent requests. **Solved without needing
Atlas's transaction support after all** — a single atomic `findOneAndUpdate` with
`$expr: { $lt: ["$enrolledCount", "$capacity"] }` (comparing two fields of the *same* document)
reserves a seat, since MongoDB guarantees a single document's own update is atomic regardless of
topology. Simpler and more portable than a multi-document transaction would have been — works
even on standalone (non-replica-set) MongoDB, so the local dev DB and Atlas behave identically
here. `CourseOffering` gained `capacity`/`enrolledCount`; if the post-`Enrollment.create()` step
fails for any reason (most commonly: already enrolled, via the unique index), the reserved seat
is explicitly released again — the increment must never outlive a failed enrollment.

`Term` gained a registration window (`registrationOpensAt`/`registrationClosesAt`), deliberately
separate from its own academic date range — real registration windows open well before a term
starts, not for its whole duration — and treated as **closed** whenever either bound is unset,
never as "always open," so missing data can't accidentally grant access. `Course` gained
`prerequisites` (other Course refs) — `registrationController.getUnmetPrerequisites` checks for
a passing (`finalLetter !== "F"`) *finalized* `Grade` in each prerequisite, in any term/offering,
directly reusing Phase 2's `Grade` model — a concrete example of Phase 2 paying forward into
Phase 3, not just Phase 1 into Phase 2.

New `GET /api/registration/offerings` (Student — offerings in the active/given term the student
isn't already in, each with seats remaining and which prerequisites, if any, are still unmet),
`POST /api/registration/offerings/:id` (register, enforcing window + prerequisites + the atomic
capacity reservation, in that order), `DELETE /api/registration/offerings/:id` (drop — not gated
on the registration window, matching how most real registrars separate a drop deadline from
registration itself, which this pass doesn't model separately). New student-facing **Register**
page (currently-enrolled list with a Drop action, available-offerings list with seats/
prerequisite status and a Register action) and matching admin UI additions to
`AdminCourses.jsx`: registration-window fields on Term, a prerequisites multi-select on the
catalog form, a capacity field on the offering form. `bulkEnrollFromCSV` (admin's existing
enrollment path) now also increments `enrolledCount` — never capacity-checked, since admin
enrollment is a deliberate override, but the seats-remaining display needs to stay accurate
regardless of which path actually filled a seat.

**Caught and fixed two real bugs during verification, both the same shape**: `createCourse`
never actually read `prerequisites` OR `creditHours` off `req.body` — both new fields silently
fell back to their schema defaults (`[]` and `3`) no matter what an admin typed into the form.
Caught the `prerequisites` miss immediately (a student who should have been blocked from a
course wasn't); the `creditHours` miss had been silently live since Phase 2 and was only caught
now with a dedicated non-default-value test — Phase 2's own verification had only confirmed the
*existing*, backfilled courses computed GPA correctly, never that a *newly created* course
actually persisted a submitted credit-hours value. Fixed by destructuring both fields into the
`Course.create()` call; the one catalog course already created through the buggy path during
this session's own verification was corrected with a direct one-off update rather than deleting
and recreating it.

Verified end-to-end: a student without a passing `CS201` grade is correctly shown "Missing
prerequisite(s)" with Register disabled for a course requiring it; a student who does have one
registers successfully; a capacity-1 offering correctly shows "Full" to a second student once the
first has taken the seat, and correctly frees back up the moment the first student drops it — the
actual race-condition-safe seat accounting confirmed working, not just the happy path. Zero
console errors throughout, plus a final full-app regression pass across all three roles' existing
nav items to confirm nothing else in the app regressed from these model changes.

**University-oriented item 7 (fee automation) is now built** — `FeeChallan.amount` no longer has
to be typed in by hand for the common case. A new `FeeStructure` model (`term` unique ref +
`perCreditHourRate` + `fixedFees`) is a policy an admin sets once per `Term`, deliberately kept
separate from `FeeChallan` itself. `FeeChallan` gained an optional `term` field — `null` for every
manually-created challan (that flow is untouched, still needed for exceptions/corrections), set
only by the new bulk `POST /api/fee-challans/generate` (Admin, `{termId, dueDate, description}`)
in `feeChallanController.generateChallansForTerm`: finds every `CourseOffering` in that term, sums
each enrolled student's total credit-hour load across their `Enrollment`s into those offerings
(via `Course.creditHours`, added back in Phase 2), computes
`amount = creditHours × perCreditHourRate + fixedFees`, and creates a `FeeChallan` per student —
reusing the exact same model, PDF pipeline (`generateFeeChallanPdf`), and notification call
(`notifyUsers`) the manual flow already had, zero duplication. **Idempotent by design**: a student
who already has a `FeeChallan` for that `term` is skipped rather than double-billed, so re-running
the same term after a batch of new registrations only bills the newly-registered students — the
`term` field on `FeeChallan` is what makes that check possible without maintaining a separate
"already billed" list. `AdminFeeChallans.jsx` gained two new cards above the existing manual
create form: "Fee Structure (per Term)" (set/update the rate — an upsert, so resubmitting for the
same term corrects it rather than creating a duplicate `FeeStructure`) and "Auto-Generate Challans
from Registration" (pick a term + due date, generate, see a generated/skipped summary inline).
Verified end-to-end via direct API calls (bypassing the UI to get exact numeric assertions): set
Fall 2026's rate to Rs. 8,000/credit-hour + Rs. 5,000 fixed, generated challans for all three
enrolled students, and confirmed Ali Raza's challan came out to exactly Rs. 101,000 —
12 registered credit hours (`CS401`+`CS201`+`DB101`+`OOP231`) × 8,000 + 5,000, matching hand
computation exactly; re-ran generation for the same term and confirmed all three were skipped
("Already billed for this term") with zero new challans created; confirmed a student token gets
403 on both `POST /fee-challans/structures` and `POST /fee-challans/generate`. Followed by a
Playwright pass on the real UI (admin login → Fee Challans) confirming both new cards render with
the saved structure and generated challans visible, zero console errors.

**University-oriented item 5 (roles narrower than admin) is now built** — `registrar`, `hod`
(Department Head), and `advisor` join the four existing roles, each scoped to a slice of what
Admin can do rather than granted full admin power, per the roadmap doc's own framing. This item
was flagged there as the **lowest-risk** of the remaining roadmap items specifically because
`authorize()` is already role-array-based and role-agnostic (proven when `parent` was added
earlier), and both new scoping patterns — "a set of linked students" and "one department" — reuse
shapes that already exist and work.

A new `Department` model (`name`, `code` — deliberately minimal, same spirit as `Term`) gives
`hod` scoping something concrete to scope to; `Course` gained an optional, nullable `department`
ref (every pre-existing catalog course stays valid, untagged) settable at creation time via
`AdminCourses.jsx`'s catalog form. `User` gained an optional `department` ref, meaningful only for
role `hod` — set at account-creation time (`AdminUsers.jsx` shows a "Heads Department" picker only
when role is Department Head) via a new optional `departmentId` on `POST /api/users`.

**Registrar** — "owns terms, offerings, registration rules," never user/fee/salary management.
Given `authorize("admin", "registrar")` on `createTerm`, `createOffering`, `createCourse` (catalog
creation is bundled in too — splitting it out would have meant a registrar seeing a form they
can't submit), `bulkEnrollFromCSV`, and `getEnrollments`; `getCourses` treats `registrar` the same
as `admin` (sees every offering, not just one teacher's own). `getEnrollments`'s manager check was
deliberately NOT added to the shared `assertCourseManager` helper — that helper is also used by
`transcriptController`'s grading endpoints, and widening it there would have accidentally handed a
Registrar grading access, which is out of scope per the roadmap doc. Caught one real gap during
verification: `GET /api/users` was admin-only, but a Registrar's own offering-creation form needs
it to populate the teacher picker — fixed by splitting `userRoutes.js`'s single
`router.use(protect, authorize("admin"))` into per-route authorization, so `GET /` opens to
`registrar` too while `POST`/`PUT` (create/edit accounts) stay admin-only. `RegistrarDashboard.jsx`
reuses `AdminCourses.jsx` directly rather than duplicating it — the backend already authorizes
`registrar` on every endpoint that page calls, so nothing there silently 403s.

**Department Head (`hod`)** — "sees department-level reporting," own department only. New
`GET /api/departments/:id/report` (Admin, or the HOD whose own `User.department` equals `:id` —
checked inline, a different department id is a 403) returns every catalog course tagged to that
department, every `CourseOffering` of those courses with enrollment counts, and a department-wide
average of every finalized `Grade` in it — reusing the `Grade` model from Phase 2 rather than a
parallel aggregation. `HodDashboard.jsx`'s one nav item, "Department Report," reads its own
department id off `GET /api/auth/me` (which now also returns `department`) and requests that
department's report directly — no department-picker needed, since an HOD only ever has one.
The roadmap doc's "approves things within one department" was deliberately left unbuilt: there's
no concrete approval gate anywhere in the app for an HOD to sit in front of (course-offering
creation isn't gated on approval today), and inventing one wasn't asked for — this pass is
view-only for HOD, a scoping call worth flagging rather than silently narrowing.

**Advisor** — "sees a specific set of students' registration and degree progress." New
`AdvisorLink` model, byte-for-byte the same shape as `ParentLink` (admin-managed join collection,
not an embedded array), admin-managed via `POST/GET/DELETE /api/advisor-links`. `transcriptController`
was split into `computeTranscriptForStudent(studentId)` (the pure aggregation, unchanged) and the
thin `getMyTranscript` wrapper — the same split pattern Phase 2 established for
`computeAnalyticsForStudent`/parent — so `advisorLinkController.getAdviseeTranscript`
(`GET /api/advisor-links/:studentId/transcript`, advisor-only) can check `AdvisorLink.exists()`
BEFORE calling that exact same function, never a parallel implementation. `getAdviseeRegistration`
(`GET /api/advisor-links/:studentId/registration`) covers the "registration" half — every
`CourseOffering` a linked advisee is currently enrolled in. "Degree progress" (the roadmap
doc's phrase) is covered by the transcript endpoint, since a full degree-audit (roadmap item 8,
unbuilt) doesn't exist yet to give a narrower or more literal answer. `AdvisorDashboard.jsx`'s "My
Advisees" reuses `ParentDashboard.jsx`'s child-picker pattern (renamed to an advisee picker) —
GPA/credit-hour stat cards, current registration, full transcript-by-term — for whichever advisee
is selected.

Verified end-to-end via direct API calls (not just the happy path — every 403 boundary tested by
actually logging in as each new role, not proxied through an admin token): a Registrar created a
real term and offering, saw all offerings app-wide, and was correctly blocked from creating user
accounts and from fee-challans data; a `hod` account correctly saw a real department report
(1 catalog course, 1 offering, accurate enrollment count) for its own department and got a 403 for
a second, different department, plus 403s on creating offerings/departments; an `advisor` account
linked to Ali Raza got back a transcript response byte-identical to Ali's own `GET /transcript/me`,
a correct 5-offering registration list, a 403 for an unlinked student, and a 403 on the admin-only
full link listing. Followed by a Playwright pass logging into all three new dashboards plus the
two new Admin nav items ("Departments," "Advisor Links") and the conditional HOD department-picker
on the Create User form — all rendering real data, zero console errors.

**University-oriented item 6 (scheduling and conflict detection) is now built** — scoped exactly
as the roadmap doc split it: *checking* a manually-built schedule for conflicts is what got built;
*auto-generating* an optimal timetable from scratch stayed explicitly out of scope, flagged there
as a genuinely hard constraint-satisfaction problem real SIS vendors have whole teams for.

`CourseOffering` gained an embedded `schedule` array — `{dayOfWeek (0–6), startTime, endTime
("HH:MM" 24-hour strings), room}` per weekly meeting slot, entered manually on the offering-
creation form, not generated. Empty by default so every pre-existing offering stays valid
unchanged and is simply never conflict-checked — `utils/scheduleConflict.js#findScheduleConflict`
treats a missing schedule on either side as "nothing to conflict," never as an automatic match.
Times are compared as plain strings (`"09:00" < "10:30"`) rather than parsed into `Date` objects
— correct and dependency-free for zero-padded 24-hour `HH:MM`, which the schema's own regex
enforces.

**Teacher double-booking** is checked in `offeringController.createOffering`: before creating a
new offering with a non-empty schedule, every other offering the same teacher already has *in the
same Term* is checked for an overlapping slot, and a conflict is a flat 400 naming the colliding
course and the exact overlapping time — deliberately scoped to "same term" only (this project's
`Term` model doesn't enforce non-overlapping date ranges across terms, and guarding against a
teacher double-booked across two terms that happen to overlap in real dates wasn't asked for).

**Student double-booking** is checked in `registrationController.registerForOffering` — a new
`getStudentScheduleInTerm(studentId, termId)` helper (shared with `getRegistrationOfferings`, so
the exact same comparison logic backs both) computes what the student is already enrolled in for
that term, and a conflict is rejected the same way the seat-capacity check right below it already
is: enforced server-side, not just surfaced as a disabled button, so a determined student can't
just POST straight past the UI (the exact same principle already established for the quiz time
limit). `getRegistrationOfferings` ALSO surfaces this as a `scheduleConflictWith` field per
offering — the same "tell the frontend *why* a button is disabled instead of just failing on
click" pattern `unmetPrerequisites` already established — so `Register.jsx` can show a real reason
("Schedule conflict with SCHA101 (Monday 09:00–10:30)") next to a disabled Register button, not
just a generic rejection after the fact.

`AdminCourses.jsx`'s offering-creation form (reused as-is by `RegistrarDashboard.jsx`, so a
Registrar gets this for free) gained an "Add meeting time" row builder — day dropdown, two time
inputs, an optional room field, one row per weekly slot — and every offering listing everywhere
(`AdminCourses.jsx`'s own list, `Register.jsx`'s "Currently Enrolled" and "Available Offerings")
now shows the schedule inline when one exists.

Verified end-to-end via direct API calls with exact assertions, not just happy-path checks: a
teacher assigned an overlapping second offering was correctly rejected with a message naming the
real conflicting course and time; a back-to-back slot (one offering ending exactly when another
starts, `10:00`–`10:30` immediately followed by `10:30`–`11:30`) was correctly accepted as NOT
overlapping — a real boundary-condition check, not just "any two slots on the same day conflict."
A student enrolled in one offering was then correctly blocked from registering into a second,
differently-taught offering with an overlapping time — confirming the conflict check is genuinely
schedule-based, not a same-teacher-only check — and the exact same conflict was independently
confirmed to already be visible as a `scheduleConflictWith` hint before the student ever clicked
Register. Followed by a Playwright pass confirming the schedule builder, the inline schedule
display, and the disabled-button-with-reason all render correctly with zero console errors.

**University-oriented item 8 (degree audit) is now built — the full roadmap is complete.** Scoped
exactly as the roadmap doc's own risk assessment split it: "a program requiring a fixed list of
courses is very buildable" is what got built; elective categories, transfer credit, and a
minimum-grade-per-course rule stayed explicitly out ("the kind of feature real SIS products spend
years on — full generality isn't realistically worth chasing here").

New `Program` model — `name`, `code`, a FIXED `requiredCourses` array (catalog `Course` refs),
`totalCreditHoursRequired`, and `minGpaToGraduate` (default 2.0). `User` gained an optional
`program` ref, meaningful only for role `student` — assignable at creation (`AdminUsers.jsx`'s
create form, mirroring the `hod`→`department` picker) OR any time later via
`PUT /api/users/:id` (a new inline "assign program" `<select>` next to every student row in
Manage Users) — later assignment is the realistic path, since Programs will typically be defined
well after students already exist.

`degreeAuditController.computeDegreeAudit(studentId)` is the one place this is computed, reused
by both the student's own view and the advisor's — same split-function pattern as
`computeAnalyticsForStudent`/`computeTranscriptForStudent` before it. It calls
`computeTranscriptForStudent` (Phase 2) for GPA, checks each required course for a passing
(`finalLetter !== "F"`) finalized `Grade` in any term/offering (the exact same rule
`registrationController.getUnmetPrerequisites` already uses for prerequisites), and separately
sums "earned" credit hours from only the PASSING grades — deliberately NOT the same number as
`transcript.cumulativeCredits`, which correctly also counts a failed course's credit hours toward
GPA math (an F still lowers your GPA at full weight) but hasn't actually been "earned" toward a
degree. **Academic standing** (`Good Standing` / `Academic Probation` / `Academic Suspension`) is
computed from fixed 2.0/1.0 cumulative-GPA bands — the roadmap doc's own "probation/suspension
thresholds based on GPA" — deliberately fixed constants, not a per-program setting (unlike
`minGpaToGraduate`, which is). `readyToGraduate` is `true` only when every required course is
passed AND earned credit hours meet the program's total AND cumulative GPA meets its minimum.

`GET /api/degree-audit/me` (Student) and `GET /api/advisor-links/:studentId/degree-audit`
(Advisor, `AdvisorLink`-gated same as the transcript/registration endpoints beside it) both return
the identical shape — a new shared `DegreeAuditView.jsx` component renders it once, used by both
the student's new "Degree Audit" nav item (`DegreeAudit.jsx`) and `AdvisorDashboard.jsx`'s advisee
view (appended below the existing transcript section). This is exactly what item 5's own writeup
flagged as deferred — "'degree progress' is covered by the transcript endpoint, since a full
degree-audit doesn't exist yet" — now genuinely covered by the real thing. New "Programs" nav item
(`AdminPrograms.jsx`) lets an admin define programs (required-courses multi-select from the
catalog, same UI pattern as `AdminCourses.jsx`'s prerequisites picker).

Verified end-to-end via direct API calls with exact assertions: built a test program requiring
CS201 + DB101 (Ali Raza had a finalized passing grade in the former, none yet in the latter) —
before assignment, `hasProgram: false`; after assignment, `completedRequired: [CS201]`,
`remainingRequired: [DB101]`, `creditHoursEarned: 3` (only CS201's, not DB101's, since it isn't
passed yet), `readyToGraduate: false`. Finalizing Ali's DB101 grade at 90% (as the real teacher,
through the real HITL grading endpoint) flipped `remainingRequired` to empty,
`creditHoursEarned` to 6, and `readyToGraduate` to `true` — the actual state-transition confirmed
working, not just a static snapshot. The advisor's view of the same data came back
byte-identical to the student's own. Followed by a Playwright pass across all three surfaces
(student's Degree Audit page showing the real "ready to graduate" trophy banner, admin's Programs
page, and the advisor's advisee view with the degree audit section appended below the transcript)
— zero console errors. One unrelated hiccup surfaced mid-verification and was resolved, not a code
bug: the local Vite dev server was serving a stale cached transform of `StudentDashboard.jsx`
(missing the new nav item entirely) even after the file was updated on disk — the same class of
issue this file already documents once before ("Vite stale-cache issue... cache-clear + restart
resolved it"); killing and restarting the dev server fixed it immediately.

**AI-quality initiative, post-backlog — Novva Assistant now streams its replies.** With the
university-oriented roadmap complete, focus shifted to AI quality itself, since AI is this
project's core differentiator. First improvement: the chatbot no longer makes a student wait
silently for Gemini's full ~20s free-tier response before anything appears — it now streams the
answer token-by-token, the same way a real chat product does, with zero change to retrieval
quality or grounding (that's a separate, larger upgrade — real embedding-based retrieval instead
of keyword overlap — still on the list, not done here).

`geminiProvider.js` gained `chatStream({context, question, history})`, an async generator hitting
Gemini's `:streamGenerateContent?alt=sse` endpoint instead of `:generateContent` — each SSE frame's
JSON payload carries only that frame's incremental text, so yielding it directly (no
de-duplication) is correct. Read via the raw `response.body.getReader()` rather than relying on
`for await` support landing directly on a Web `ReadableStream`, for portability across Node/undici
versions. `services/ai/index.js`'s failover chain gained a streaming-aware counterpart,
`streamWithFailover` — the key subtlety: once a provider has yielded even one delta, the caller
(an already-open HTTP response) may already be showing that partial text, so failing over to a
different provider mid-stream would corrupt what's on screen. Failover therefore only ever
triggers BEFORE the first delta (e.g. a bad API key rejected immediately); once a provider starts
yielding, the chain commits to it, matching `callWithFailover`'s same "try the next provider on
failure" philosophy, just gated on whether anything has been sent yet. A provider with no
`chatStream` (openai/nvidia — not converted to streaming in this pass, since Gemini is the default
and this was scoped to ship the primary path first) transparently falls back to its plain `chat()`
and yields the whole answer as one delta, so the failover chain still produces a complete response
even without incremental UX for a fallback provider.

`chatController.sendMessage`'s response contract changed from a single JSON object to a chunked
`application/x-ndjson` stream of `{type: "start"|"delta"|"done"|"error", ...}` lines — the one
real design constraint this created: everything that can still fail with a normal HTTP error
(bad course id, not enrolled, empty message) happens BEFORE any streaming header is written, so
those keep working exactly as before via `asyncHandler`; anything that fails AFTER streaming has
started (a mid-answer Gemini error) has to become an `{"type":"error"}` line on the stream itself
and `res.end()`, never a `res.status()`/`throw`, since Express can't set response headers a second
time once they've been sent. The zero-cost refusal path (no context at all) is unchanged in
spirit — it's just now a single `"delta"` event with the fixed string instead of the old single
JSON field. `Message` persistence (both `userMessage` and the final `assistantMessage`, sources
included) is completely unchanged — only how the answer gets to the browser changed, not what gets
stored.

Frontend: `api/chat.js` gained `sendMessageStream()`, using raw `fetch` (not the shared axios
instance, which doesn't expose an incremental `ReadableStream` reader for browser requests) to read
the NDJSON stream and invoke `onStart`/`onDelta`/`onDone`/`onError` callbacks as lines arrive.
`ChatBot.jsx`'s old "Thinking…" bouncing-dots indicator now only shows before the first token
lands — the instant text starts streaming in, the same bubble slot renders the growing answer via
the existing `formatMessage()` (bold-markdown-to-React-node) renderer, unchanged, so a student
watches the reply build up in real time instead of staring at static dots for the whole ~20s.

Verified end-to-end via a raw stream-reading script (bypassing the UI to inspect exact timing):
confirmed genuine multi-chunk delivery (3 separate `delta` events for one real answer, not the
whole thing in one frame), confirmed the final persisted `Message.content` is byte-identical to
the concatenation of every streamed delta, and confirmed the first token reliably arrives in
~4 seconds — much sooner than the ~20s it used to take for anything to appear at all. Followed by
a Playwright pass capturing the actual visual transition: bouncing dots visible before the first
token, then the real streamed answer rendering correctly with its bold-markdown formatting intact
— zero console errors throughout.

**AI-quality initiative, part 2 — real embedding-based retrieval replaces keyword overlap.**
The bigger lever on actual answer *quality* (not just perceived speed): `ragEngine.js`'s original
`selectRelevantChunks` is TF-style keyword overlap, which misses a genuinely relevant chunk the
moment a question paraphrases it with different words — "how does a routine calling itself work"
shares zero exact tokens with a chunk that says "a function invokes itself," since nothing in this
pipeline does stemming. That's now fixed with real semantic search, while keeping the whole thing
degrade-safe rather than a hard swap.

New `services/ai/embeddings.js` — deliberately **not** part of the `services/ai/index.js` failover
chain, on purpose: a cosine-similarity comparison is only meaningful between two vectors from the
same embedding model. If a chunk's vector came from Gemini and a query vector came from a
different provider after failover, comparing them would silently produce garbage rankings rather
than a visible error — worse than no fallback. This module always calls Gemini directly via
`embedTexts`/`embedQuery` (batched through `:batchEmbedContents`, capped at Gemini's 100-request
batch limit); any failure is caught by every caller and treated as "no embeddings available,"
never routed to a different provider's embedding space. **Caught a real model-retirement issue
during verification** — `text-embedding-004` (the initial default) is already unavailable on this
API key/version ("404: not found... or is not supported for embedContent"), the exact same class
of issue CLAUDE.md already documents for the chat model. A live `ListModels` call confirmed which
embedding models this key actually supports; switched the default to `gemini-embedding-001`, kept
overridable via `GEMINI_EMBEDDING_MODEL`, matching `GEMINI_MODEL`'s own precedent so a future
retirement is an env var change, not a code change.

`Material` and `Assignment` both gained an `embeddings: [{chunkIndex, text, vector}]` array,
computed once at upload/replace time — **in the background**, after the HTTP response is already
sent (`materialController.embedMaterialInBackground` / `assignmentController.
embedAssignmentInBackground`), same "a slow AI/network call shouldn't make the user wait"
principle already established for AI grading. `checkExtractability.js` was extended to also
return the extracted `text` alongside its warning, so materialController/assignmentController
reuse it for embedding rather than extracting the same file twice. Tolerant of any failure the
same way `textExtractionWarning` already is: an embedding failure leaves `embeddings: []`, which
just means that material keeps using keyword-overlap retrieval — it never blocks or fails the
upload itself. **Deliberately not backfilled** for materials/assignments uploaded before this
feature existed — same precedent `textExtractionWarning` already set — they keep working via
keyword overlap until re-uploaded/replaced.

`ragEngine.selectRelevantChunksSemantic` is the new selection function `chatController.sendMessage`
calls (for both LECTURE EXCERPTS and ASSIGNMENT EXCERPTS) in place of the old
`selectRelevantChunks`: chunks WITH a precomputed vector are ranked by cosine similarity against
the embedded query (threshold 0.5, tunable); chunks WITHOUT one (legacy materials) are still
ranked by keyword overlap rather than dropped, so nothing silently disappears from retrieval. If
NO chunk in the pool has a vector yet, or embedding the query itself fails at request time (API
down), the whole thing transparently degrades to the exact pre-upgrade keyword-overlap behavior —
a pure upgrade with a real safety net, never a regression path. `chatController.buildCourseChunks`
/`buildAssignmentChunks` also skip re-extraction entirely for a material/assignment that already
has embeddings — its stored `{text, vector}` pairs are used directly, which is both faster (no
PDF/DOCX parsing on every chat message) and correct (a vector is only meaningful against the
exact chunk text it was computed from).

**Verified with a genuinely adversarial test, not a favorable one**: three chunks (recursion,
stacks, hashing) and a real paraphrase of the recursion chunk written to share ZERO exact tokens
with it (e.g. "invoke" vs. "invokes," "reduced" vs. "smaller" — this pipeline has no stemming, so
these count as completely different words). The OLD keyword method returned **zero** results for
that query — the chatbot would have shown the refusal for a genuinely answerable question. The
NEW semantic method correctly ranked "Recursion" highest (cosine 0.764) well above the two
unrelated chunks (0.568, 0.530). Followed by a full real end-to-end HTTP pass — not just the
isolated function test — through the actual upload endpoint: uploaded a real `.txt` material with
that exact recursion content, waited for the background embedding job to finish (confirmed via
the materials list showing `embeddings.length > 0`), then asked the same zero-overlap paraphrase
as a real enrolled student through the real streaming chat endpoint. It answered correctly,
grounded in and quoting the uploaded material, with the correct source citation — the exact
question that would have hit the refusal before this change. A genuinely off-topic control
question (capital of France) in the same conversation thread still correctly triggered the
refusal, confirming the upgrade didn't loosen the "never invent an answer" guarantee. Confirmed in
the real browser via Playwright too — zero console errors, correct citation pill rendered.

**AI-quality initiative, part 3 — AI quiz generation gains explanations and subjective questions.**
Two real gaps in `services/ai/*Provider.js#generateQuiz`: it was MCQ-only (a teacher's manual path
already supported subjective questions, but AI generation never did), and no question — mcq or
subjective — carried any explanation of the right answer, so a student who got something wrong
learned nothing from it beyond the raw score.

`Question` gained `explanation` and `modelAnswer`, both `select: false` — the exact same "don't
leak the answer key early" treatment `correctOptionIndex` already has, since an explanation of the
correct answer is just as much an answer-key leak as the index itself would be if shown to a
student mid-attempt. `quizController.getQuizById` extends its existing manager-only
`.select("+correctOptionIndex")` to also select these two for the owning teacher/admin (needed to
review/edit an AI draft or a saved quiz); a student's view never includes them, before or during
an attempt — confirmed live.

All three AI providers' `generateQuiz` gained an `includeSubjective` param (default `false`,
preserving the exact original MCQ-only behavior for anyone not opting in) and a `type` field per
question. Every question, regardless of type, always carries every schema field with a sentinel
for whichever doesn't apply — an mcq question's `modelAnswer` is `""`, a subjective question's
`correctOptionIndex` is `-1` — because OpenAI/NVIDIA's `strict: true` JSON-schema mode requires
every `required` field present on every object; Gemini's schema was kept identical on purpose so
the exact same shape works regardless of which provider in the failover chain actually serves the
call. A subjective question's `modelAnswer` is a real sample answer the AI drafts for the teacher
to review — never used to grade anything automatically, matching this project's every other AI
draft (HITL: the teacher's own saved question data is the only thing that's ever real).

**Revealing the answer key required a genuinely new capability, not just a data change**: a new
`GET /api/attempts/:id/review` (Student, own SUBMITTED attempt only — gated on `submittedAt`
existing, so a student mid-attempt can never look up the answer key and finish with it) returns
every question with `correctOptionIndex`/`explanation`/`modelAnswer` now selected, alongside that
student's own answer and correctness. `QuizAttempt.jsx`'s result screen gained a "Review My
Answers" toggle — expands into a per-question breakdown (correct option highlighted green, the
student's wrong pick highlighted red if applicable, the explanation below, and for a subjective
question the model answer plus the teacher's actual score/feedback once graded, or "Awaiting
teacher review" until then).

Verified end-to-end via the real API, not just a schema check: generated 3 questions from a real
material with `includeSubjective: true` and got back a genuine mix (2 mcq + 1 subjective), every
question carrying a real explanation, the subjective one carrying a real model answer. Saved and
published the quiz, then confirmed the student's pre-submission view of it does NOT leak
`explanation`/`modelAnswer`/`correctOptionIndex` (all three came back `undefined`). Submitted real
answers (a mix of correct/incorrect), then confirmed the post-submission review correctly reveals
all three fields, computes `isCorrect` accurately per mcq, and correctly shows the subjective
answer as still `pending` (not yet graded). Confirmed an unrelated student gets 403 on someone
else's attempt review. Followed by a Playwright pass on both surfaces — the teacher's question
builder showing the generated mcq/subjective mix with editable explanation/model-answer fields,
and the student's expanded "Review My Answers" section with correct green/red highlighting — zero
console errors.

**AI-quality initiative, part 4 — rubric-guided AI grading, for both quizzes and assignments.**
Until now, `modelAnswer` (added in part 3) was purely informational — the AI grading draft always
graded "blind," from the question text alone, never seeing the model answer even when one existed.
This closes that gap with a teacher-controlled toggle: `useRubricForGrading` on both `Question`
(subjective quiz questions) and the newly-added `Assignment.modelAnswer`/`useRubricForGrading`
pair. Off by default, matching every other opt-in AI feature in this project — a model answer
written just as student-facing study material shouldn't silently start driving grades the moment
it exists.

`Assignment.modelAnswer` needed the exact same `select: false` treatment `Question.modelAnswer`
already has, for a real reason specific to Assignments: `getAssignmentsForCourse` spreads
`...a.toObject()` straight into its response for BOTH managers and students (unlike Question,
which is always queried per-role) — without `select: false` this would have leaked the rubric
answer to a student before they'd even submitted, the exact leak `Question.modelAnswer`'s own
`select: false` was already built to prevent. Every read site that needs the field back — `getAssignmentsForCourse`
(conditionally, manager-only), `getSubmissionsForAssignment` (always manager-only), and
`submitAssignment` (needs it to hand to the background grading draft) — now explicitly
`.select("+modelAnswer")`, mirroring the exact pattern `utils/scoring.js` already established for
`correctOptionIndex`.

All three AI providers' `gradeSubjective` gained an optional `modelAnswer` param and a genuinely
different prompt when it's present — not just a sentence tacked onto the existing one. The
rubric-guided prompt tells the AI to grade for whether the student's answer covers the model
answer's key points (explicitly *not* exact wording — a paraphrase that hits the same substance
should score the same as one that doesn't), and to name in its justification which points were or
weren't covered. Omitting `modelAnswer` (the default, and what every pre-existing question/
assignment does) grades exactly as before this feature existed — zero behavior change unless a
teacher explicitly opts a specific question or assignment in.

**Verified with an unambiguous, fabricated-concept test, not a real CS topic** — a real topic risks
the AI generating plausible-sounding jargon on its own (a first pass using "LIFO/FIFO" showed the
AI already knew those terms regardless of the rubric, a false-positive signal). Invented a fake
"Zorblatt normalization" concept with three fake named stages (glinting, tessellation, phase-lock)
that the AI has zero chance of knowing from training — with the rubric OFF, a real Gemini call
correctly graded a vague answer generically with no mention of the fake stages; with the SAME
question/answer and the rubric ON, the AI's justification explicitly named "glinting, tessellation,
and phase-lock" as the specific points the student missed — a signal that could only have come
from the injected model answer, not something invented or already known. Confirmed identically for
both a quiz subjective question and a real Assignment submission, through the real HTTP endpoints
end-to-end (not just an isolated provider call) — including polling past a slow real Gemini
response to rule out a timing false-negative. Also confirmed the pre-submission leak boundary
holds for both: a student's view of the quiz never includes `modelAnswer`, and a student's
assignment list (`GET /courses/:id/assignments`, the endpoint that spreads every field) never
includes it either. Followed by a Playwright pass confirming both the quiz question builder's and
the assignment form's rubric checkboxes render correctly (disabled until a model answer is
actually typed) with zero console errors.

**AI-quality initiative, part 5 — fixed the citation-misattribution bug, and Novva Assistant
tutors instead of just answering.** Two smaller, final items closing out this initiative.

**Citation fix.** `Message.sources` used to be computed from what merely matched the QUESTION
(any chunk `selectRelevantChunksSemantic` returned) — but the AI might have actually answered from
a completely different context section, so the citation pill sometimes named a real material that
had nothing to do with the actual answer. New `ragEngine.classifyGenuineSources(answerText,
relevantChunks)` fixes this by embedding the ANSWER itself (once, after streaming completes — this
runs after the full text is already assembled, so it adds zero perceived latency to what the
student sees) and keeping only chunks the answer is actually semantically close to, instead of
every chunk that happened to match the question. `chatController.sendMessage` now computes
`sourceMaterialIds` after the streaming loop, not before it — REQUESTED MATERIAL(S) stays
unconditionally attributed, since that path injects a specific named material's FULL text with no
real ambiguity about whether the answer could be from it; only the top-5 LECTURE EXCERPTS pool
needed this reclassification.

Getting the actual matching criteria right took two real iterations, both caught by deliberately
adversarial testing rather than a favorable case:
1. A flat cosine-similarity floor alone doesn't work — confirmed live that an answer entirely
   about recursion scored 0.88 against the real chunk it came from, but STILL scored 0.59 against
   a completely unrelated hashing chunk (same-domain technical prose shares an elevated baseline
   similarity regardless of genuine topical overlap). Fixed with `SOURCE_ATTRIBUTION_MARGIN`
   (0.15) — a chunk only counts if it's within that margin of the single best-matching chunk, not
   just above some absolute cutoff. Confirmed this margin doesn't wrongly exclude a genuine second
   topic either: an answer that actually covered two topics scored 0.768/0.781 — a ~0.01 gap,
   comfortably inside the margin, so both correctly stay cited.
2. Live UI testing (not the isolated test) caught a second, subtler collision the first fix
   missed: a materials-listing answer ("...uploaded: 1. real_test.txt 2. Recursion Semantic Test")
   that only ever MENTIONS a material's title — never discussing its actual content — still
   scored 0.62 against that material's content chunk, just from the word "Recursion" appearing in
   both, comfortably clearing the original 0.5 floor reused from `selectRelevantChunksSemantic`.
   Fixed with a dedicated, stricter `SOURCE_ATTRIBUTION_FLOOR` (0.65) specific to answer-to-chunk
   classification — deliberately not the same constant as query-to-chunk retrieval, since they're
   different comparisons with different score distributions. Re-verified after the fix that the
   materials-listing case now correctly gets zero sources while the genuine content-summary case
   (0.88) and both-topic case (0.77/0.78) still correctly do.

**Tutoring-style prompt.** All three providers' `CHAT_SYSTEM_PROMPT` (kept byte-identical across
providers, confirmed by comparing the actual runtime string values, not just the source text —
the files themselves have different line-ending styles from being touched at different points in
this project's history) gained rule 6: for a conceptual "how/why does this work" question, briefly
reinforce the answer with a short worked example or analogy, or one focused follow-up question —
explicitly scoped to skip this entirely for simple factual lookups (what's due, what's uploaded, a
specific score), so it doesn't pad every reply. Confirmed live with a real A/B: asking "why does a
recursive function need a base case?" got a genuine, freshly-generated analogy each time (a ladder
with a floor; a line of people passing a message back) plus a numbered conceptual breakdown, while
"what materials have been uploaded to this course?" stayed a plain two-item list with no padding —
confirming the AI correctly discriminates between when the extra reinforcement helps and when it
would just be noise.

Both fixes verified end-to-end via the real streaming chat endpoint (not shortcuts) and a
Playwright pass across all scenarios above — zero console errors throughout.

**AI-quality initiative, part 6 — the parent chatbot catches up: streaming + its own tutoring-
style prompt.** Everything above landed on the student chatbot first; this brings the parent
portal's AI Assistant to the same baseline for the two items that actually apply to it. Embedding-
based retrieval and the citation fix do NOT apply here — the parent chatbot has never used RAG
chunks (it's grounded in an analytics summary, not lecture documents) and `ParentMessage` has no
`sources` field at all, so there was nothing to retrieve or misattribute in the first place.

`parentChatStream` was added to `geminiProvider.js` only (mirroring `chatStream`'s exact
`runChatStream(PARENT_CHAT_SYSTEM_PROMPT, ...)` pattern) — `openaiProvider.js`/`nvidiaProvider.js`
don't implement it, same as `chatStream` before them, so `services/ai/index.js`'s existing
`streamWithFailover` transparently falls back to their plain `parentChat()` if the chain ever
fails over past Gemini. `parentChatController.sendMessage` converts to the same NDJSON streaming
contract as the student chatbot's `sendMessage` — genuinely simpler here, since there's no
`sources` classification step to run after the stream completes. `ParentDashboard.jsx`'s
`ParentChat` component picked up the identical dots-then-growing-text pattern `ChatBot.jsx`
established, rendering the streamed text as plain text (no `formatMessage` needed — the parent
chat's system prompt has always forbidden all markdown, unlike the student chat's permitted
`**bold**`).

The tutoring-style addition to `PARENT_CHAT_SYSTEM_PROMPT` (kept byte-identical across all three
providers, same as the student one) is a genuine adaptation, not a copy-paste of the student
version — a parent needs an actionable suggestion, not a worked example testing their own
understanding: "when discussing a weak topic, briefly suggest ONE concrete way the parent could
support their child at home... skip it entirely for a simple factual lookup." Confirmed live: "how
can I help at home" got a real, specific suggestion grounded in the actual weak quiz ("ask your
child to walk you through the two questions they got right on that quiz — teaching the concept
back to you reinforces their understanding"), while "how many quizzes has my child taken?" stayed
a single plain sentence with zero padding. Verified through the real streaming endpoint (headers
arrive immediately, persisted content matches the streamed text exactly) and a Playwright pass on
the actual Parent Dashboard — zero console errors.

**Live client-side search added across every list that actually grows, post-backlog.** Surveyed
every list-heavy page in the app first — the right call for each list depended on how it actually
grows: Manage Users (24+ accounts and counting with every enrollment), Grade Approvals (pending
answers span every course a teacher owns), Fee Challans/Salary Slips (one row per student/employee
per billing cycle, genuinely unbounded), Course Offerings (Admin/Registrar), and per-course
Materials/Assignments/Attendance-marking/Grades rosters (Teacher & Student) all clearly grow
without bound. Parent Links/Advisor Links/Departments/Programs/the course-switcher sidebars were
deliberately left alone — these stay small by real-world cardinality (a handful of departments, a
student has a handful of courses per term), and adding a search box to a 5-10 item list would just
be UI clutter for a problem that doesn't exist.

New shared `components/ui/SearchInput.jsx` — a plain controlled text input with a search icon and
a clear (Γ—) button, added to the `ui/` barrel alongside the project's other shared primitives.
Every one of these lists is small-to-medium (dozens to low hundreds of rows), so a **client-side
live filter** (typing narrows the already-loaded array in React state) is the right-sized fix
everywhere — none of these realistically need a backend search endpoint or index, which would be
solving a scale problem this project doesn't have. Each page's filter predicate is a plain
case-insensitive substring match against whichever fields make sense for that list (name/email for
Users, student/quiz/course for Grade Approvals, student name/challan number for Fee Challans,
employee name/month for Salary Slips, code/title/teacher for Offerings, title for Materials/
Assignments, student name for Attendance-marking/Grades rosters).

Covered: `AdminUsers.jsx`, `GradeApprovals.jsx`, `AdminFeeChallans.jsx`, `AdminSalarySlips.jsx`,
`AdminCourses.jsx`'s offerings list, and `TeacherCourses.jsx`'s Materials/Assignments/Attendance-
marking/Grades tabs, plus `StudentCourses.jsx`'s Materials/Assignments tabs for the same reason on
the student side. The attendance-marking list's search box only appears once a session has more
than 5 students — a small class doesn't need it cluttering the screen.

**Caught the exact same Vite stale-cache class of issue this file already documents twice before**
— after adding `SearchInput` to `ui/index.js`'s barrel export, the dev server kept serving a
cached transform of that file missing the new export line, throwing "does not provide an export
named 'SearchInput'" and breaking the entire app (even the login page failed to render, since the
whole module graph fails to resolve when one barrel export is missing). Same fix as before:
killing and restarting the Vite dev server (this time also clearing `node_modules/.vite` for good
measure) resolved it immediately — not a code bug, a dev-server caching quirk this project keeps
running into when a *new* file gets referenced by an existing barrel file.

Verified via Playwright across all three roles and every location above: confirmed each search box
actually narrows the visible list (Manage Users 19β†’4, Fee Challans 9β†’7, Offerings 11β†’2, etc.),
confirmed a genuinely coincidental substring match works correctly and case-insensitively (typing
"ali" correctly matched both "Ali Raza" directly AND "Sana **Mali**k" / "Norm**ali**zation Test
User" as substrings — real proof the filter is doing plain substring matching, not name-tokenizing
or something fancier), and confirmed zero console errors throughout.


**Security hardening, post-backlog: rate limiting, helmet, forced first-login password change.**
`middleware/rateLimitMiddleware.js` (`express-rate-limit`) adds four limiters, all returning the
standard `{ success: false, message }` with a 429. `loginLimiter` (`POST /api/auth/login`) and
`authLimiter` (forgot/reset password) allow 10 per 15 min by default
(`AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS`). Login counts only *failed* attempts
(`skipSuccessfulRequests`) and is keyed **per account (IP + email)**, with a looser per-IP cap on top
(`loginIpLimiter`, `LOGIN_IP_RATE_LIMIT_MAX`, default 50). The first version keyed login by IP alone;
live testing showed that 10 wrong passwords then blocked even the *correct* password for every account
on that machine for 15 minutes, which on a shared demo laptop or a NAT'd campus lab locks everyone out
because of one person's typos. Forgot/reset are per-IP. Forgot/reset count every request, since forgot-password always
answers 200 and would otherwise never trip. `aiLimiter` sits after `protect` on the three AI-cost
routes (student chat send, parent chat send, AI quiz generation) and is keyed **per user**, 20/min by
default (`AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS`), so one account can't burn the whole Gemini
quota. All limiters skip under `NODE_ENV=test` unless `RATE_LIMIT_IN_TESTS=true`; `skip` is evaluated
per request, so a test can toggle it. `RATE_LIMIT_DISABLED=true` turns them off anywhere.
`TRUST_PROXY` (opt-in, set to `1` in `render.yaml`) makes `req.ip` the real client behind Render's
proxy. It is never on by default, because trusting `X-Forwarded-For` with no proxy in front would let
a client spoof its IP. `helmet` adds the standard security headers in `server.js`. One deliberate
override: `Cross-Origin-Resource-Policy: cross-origin`, since the SPA always calls the API
cross-origin and the authenticated blob downloads (materials, challan/slip PDFs) must keep working.
CORS still decides who may read anything. Frontend: `api/axios.js` never treats a 429 as a logout
(only 401 does) and guarantees a readable `message`. The two streaming chat clients (`api/chat.js`,
`api/parentChat.js`) route any non-OK response, including a 429, through the existing `onError`
path, so the message lands in the chat's usual error banner.

`User.mustChangePassword` (default `false`) is set `true` for every admin-provisioned account. The
temp-password + flag + credential-email logic now lives in the shared `utils/provisionAccount.js`
(`provisionUser`, `sendCredentialEmail`), which `createUser` uses and any other admin creation path
(e.g. a bulk/CSV user import) should use too. The flag is cleared by `PUT /api/auth/me/password`
(which now also rejects a new password equal to the current one, so a forced change can't be a
no-op) and by a completed reset. It is returned from login and `GET /api/auth/me`.
`AuthContext` keeps the flag (in `localStorage` as `novva_must_change_password`), and
`ProtectedRoute` redirects to the new `/set-password` page (`SetPassword.jsx`, same layout as
Login/ResetPassword) until it is done, so no dashboard is reachable before then. This gate is
frontend-only: the backend does not refuse other API calls from a flagged account. `seedDemo.js`
accounts are explicitly `mustChangePassword: false`. Verified via
`tests/integration/security.test.js`: 429s on login, forgot-password, and the AI route (per-user
isolation confirmed), helmet and CORS headers, and the flag's full lifecycle using a real
admin-created account's emailed temp password. The full suite and `vite build` pass. `npm audit`
shows no new advisories (the pre-existing mammoth/minimatch/mongodb/semver findings are unchanged).

**Bulk user creation from CSV, post-backlog.** `POST /api/users/bulk` (Admin only, multipart field
`file`, reusing `uploadCSV`'s memory storage and the same `csv-parse/sync` call as
`bulkEnrollFromCSV`) lives in its own `controllers/userBulkController.js` rather than growing
`authController.js`. Columns: `name, email, role, program` — role is any of
student/teacher/parent/advisor/registrar/hod; **`admin` is never importable** (a CSV is far easier to
slip a row into than the single create form, so admin accounts stay one-at-a-time). `program` is an
optional `Program.code`, students only. Every row is validated independently — missing fields, bad
email, bad role, admin role, a repeat of an email earlier in the same file, an unknown program code,
or an already-registered email each skip just that row with a reason, never the whole file. Each
created account gets a random temporary password + credential email exactly like
`createUser` (a failed email is logged, not fatal — the account already exists). Response:
`{ created: <count>, createdUsers, skipped: [{row, email, reason}] }`, `row` being the 1-based
spreadsheet line (header = 1). A `TODO(mustChangePassword)` marks where that flag should be set once
the parallel branch adding it merges. Frontend: `components/BulkUserImport.jsx` ("Import from CSV"
card on Manage Users, below Create User) — downloadable template, file picker, created/skipped badges
and a skipped-rows table; it reloads the user list in place so its own summary isn't unmounted by
the page's `LoadingState`. Covered by `tests/integration/bulkUsers.test.js`.

**Keyboard accessibility pass on the shared shell, post-backlog.** `DashboardShell.jsx`'s sidebar nav
items and Logout were clickable `<div>`s, unreachable by keyboard — now real `<button type="button">`s
(`w-full text-left` keeps them pixel-identical), `aria-current="page"` on the active item, the nav
labelled "Main navigation", and a `focus-visible`-only inset white ring (mouse clicks look exactly as
before). The hamburger gained `aria-expanded`/`aria-controls`, and **Escape closes the mobile
drawer**. `NotificationBell.jsx`: the bell has an `aria-label` including the unread count plus
`aria-expanded`, Escape closes the panel, and each notification row is a `<button>` instead of a
clickable `<div>`. Shared `ui/` sweep: `Tabs` got `role="tablist"`/`role="tab"`/`aria-selected` +
focus ring, `IconButton` defaults `type="button"` and uses its `title` as `aria-label`, `SearchInput`'s
input is labelled by its placeholder, and `CourseCard` becomes a focusable `role="button"` (Enter/Space)
only when clickable with no `actions` — every current caller passes an action button that already opens
the course, and wrapping those in a button role would hide them from screen readers. **Selector change
for tooling:** sidebar nav items are now `aside nav > button`, not `aside nav > div`.

**Teacher class analytics + gradebook export, post-backlog.** The class-level counterpart of US-11's
per-student analytics. New `classAnalyticsController.js` (no new collections): `GET
/api/courses/:id/analytics` and `GET /api/courses/:id/gradebook.csv`, both `authorize("admin",
"teacher")` on the route plus `assertCourseManager` per offering (another teacher or any student
gets 403). `loadOfferingData` loads the whole offering in a fixed ~10 queries (one per collection,
`$in`-scoped to currently-enrolled students, never one per student), then everything is in-memory
aggregation. Analytics returns a per-quiz summary (attempts, average/highest/lowest over fully
graded attempts only, pending-grading count), per-question item analysis sorted hardest first (MCQ
% correct + most commonly chosen wrong option; subjective average score over graded answers only),
per-topic class averages, "students needing attention" (overall below 60%), and the class
attendance average. The single-question resolution rule was factored out of
`recomputeAttemptScore` into `utils/scoring.js#resolveQuestion` and reused here, so a pending
subjective answer is excluded exactly the way scoring/student analytics already exclude it; a
student's overall % uses the same rule as the Grades tab's computed draft
(`computeOfferingPercentage`: settled attempts + graded submissions). The CSV has one row per
enrolled student (name, email, each quiz and assignment score, attendance %, finalized Grade
letter/%), UTF-8 with a BOM, CRLF, RFC 4180 quoting plus a formula-injection guard (a text cell
starting with `= + - @` gets a leading apostrophe), filename `gradebook_<CODE>_<section>_<term>_<date>.csv`.
Scores are numeric cells with the max in the column header ("Quiz: Midterm (out of 6)"), never a
"4/6" string, which Excel silently turns into a date; anything not yet final reads "Pending review"
/ "Not attempted" / "Not submitted" rather than a provisional number (HITL). Frontend: an
"Analytics" tab in `TeacherCourses.jsx` (one line of wiring) rendering
`components/TeacherCourseAnalytics.jsx` (stat cards, topic bars with the student page's
70/50 color bands, students-needing-attention list, quiz summary and item analysis tables, and an
"Export gradebook (CSV)" button via the authenticated blob-download pattern in
`api/classAnalytics.js`). Covered by `tests/integration/classAnalytics.test.js`: a hand-computed
fixture (including a pending subjective answer and a pending assignment being excluded), RBAC, and
the CSV's bytes/headers/escaping.

**Current vs past terms, Calendar, and course Announcements, post-backlog.**
- **Term flags on the course list.** `flattenOffering` now also returns `termName` and
  `isCurrentTerm` (additive — `term` is still the plain id). `utils/termStatus.js#isCurrentTerm` is
  the one rule: a term is current if `isActive` OR its `endDate` hasn't passed (so an upcoming term
  a student registered into isn't filed as past); unknown/unpopulated counts as current, so nothing
  is hidden by accident. `getCourses`/`getCourseById`/`createOffering` populate `term` for this.
  `StudentCourses.jsx`/`TeacherCourses.jsx` render their grid through the new shared
  `components/TermGroupedCourseGrid.jsx` (current-term cards first, a collapsed "Past terms"
  section grouped by term name). The Student/Teacher Overview "Enrolled Courses"/"My Courses"
  stat cards count current-term courses only and say so in the label. The chatbot picker and
  analytics filter still list everything.
- **Calendar.** `GET /api/calendar/upcoming?days=30` (Student/Teacher only, max 90 days,
  `calendarController.js`) returns `{ range, items, schedule, pendingGrading }`, always built from
  the caller's own offerings: assignment due dates (student: with a `submitted` flag; teacher: with
  `submittedCount`), quiz open/close windows read defensively from `Quiz.availableFrom`/
  `availableUntil` when those fields exist, the student's own unpaid fee challans, the weekly
  `CourseOffering.schedule` slots of current-term offerings, and, for a teacher, pending HITL
  grading counts per offering (pending subjective answers + pending assignment submissions). New
  "Calendar" nav item for students and teachers (`Calendar.jsx`): a Monday-first "This Week"
  timetable (weekend columns only when something is scheduled) and an "Upcoming" list grouped by
  day with type badges.
- **Announcements.** New `Announcement` collection (`courseOffering`, `author`, `title`,
  `message`, `createdAt`). `GET /api/courses/:id/announcements` (`assertCourseAccess`),
  `POST` same path and `DELETE /api/announcements/:id` (Admin/Teacher + `assertCourseManager`).
  `announcementRoutes.js` is mounted at `/api` with per-route `protect` (never `router.use`) so
  `courseRoutes.js` didn't need touching. Posting notifies every enrolled student through
  `notifyUsers` with the new `announcement_posted` Notification type. The UI is one shared
  component, `components/CourseAnnouncements.jsx` (`canManage` shows the post form + delete),
  added as an "Announcements" tab in both course-detail views. `seedDemo.js` seeds two sample
  announcements with matching notifications.
- Covered by `tests/integration/calendarAnnouncements.test.js` (12 tests): term flags on the
  course list, announcement RBAC (student can't post, another teacher and a non-enrolled student
  get 403, only the owner deletes), one notification per enrolled student, and calendar scoping
  (no other offering's assignments, no other student's or paid challans, no past-term schedule
  slots, teacher grading counts).

**Quiz integrity + question bank, post-backlog.** Three additions to the quiz flow, no new
collections. **Availability window:** `Quiz.availableFrom`/`availableUntil` (both nullable, null =
no limit, so every existing quiz stays always-open), set in the quiz builder or later via
`PUT /api/quizzes/:id/settings` (owning Teacher/Admin, `assertCourseManager`; also edits the shuffle
flags; an inverted window is a 400). Enforced server-side in `startOrResumeAttempt` — the window
gates only *starting* (403 "not open yet" / "closed"); resuming an attempt begun inside the window
is always allowed and keeps its full `durationMinutes` even if the window closes mid-attempt.
`attemptController.attemptDeadline` (startedAt + duration) stays the single cutoff for autosave.
Submit is deliberately *not* time-gated: it carries no answer data, only finalises what autosave
accepted in time, and rejecting it would strand the frontend's auto-submit-at-zero with ungradable
saved answers. The student quiz list (`GET /courses/:id/quizzes`) now also returns
`myAttemptStatus` per quiz, so `StudentCourses.jsx` shows "Opens <date>" / "Due <date>" / "Closed"
badges, disables Start outside the window, but still offers Resume / View result for an attempt
that already exists. **Per-student shuffling:** `Quiz.shuffleQuestions`/`shuffleOptions` (default
false), snapshotted onto each `QuizAttempt` at creation so a later toggle never reorders an
in-progress attempt. `utils/quizShuffle.js` derives every order deterministically from the
attempt `_id` (FNV-1a hash → mulberry32 PRNG) — nothing stored, stable across refresh, different
per student. **`Answer.selectedOptionIndex` is always stored in the ORIGINAL option index space**:
autosave maps the displayed index back (`toOriginalIndex`) before saving and echoes it back in
display space, so `scoring.js`, analytics, and the teacher results view are untouched. The start/
resume response now includes `questions` (display order, options permuted, no answer key) and
answers translated into display space; `QuizAttempt.jsx` uses those. `GET /attempts/:id/review`
returns questions in the order the student saw them with options, `correctOptionIndex` and
`studentSelectedOptionIndex` all translated together into display space (`isCorrect` is still
decided in original space). **Question bank:** `GET /api/courses/:id/question-bank?q=&topic=`
(Admin/owning Teacher via `assertCourseManager`) lists questions from every quiz in every offering
taught by that offering's teacher, answer keys included (manager-only route), plus the topic list
for filtering; `q` is regex-escaped. The builder's "Add from question bank" picker
(`components/quiz/QuestionBankPicker.jsx`) copies chosen questions into the new-quiz form — copies,
never references. New UI lives in `components/quiz/` (`QuizSettingsFields`, `QuizSettingsModal`,
`QuestionBankPicker`, `quizWindow.js`); `TeacherCourses.jsx` changes are confined to the Quizzes
tab (settings fields + bank button in the builder, an Availability column and a settings
`IconButton` per quiz). Covered by `tests/integration/quizIntegrity.test.js` (window
before/during/after incl. window closing mid-attempt, settings RBAC, shuffle determinism and
cross-student difference, correct scoring/resume/review with shuffled options, question-bank RBAC
and filters).

---

## Current Status — AI study plan + flashcards, Groq streaming, chatbot "New chat"

**AI study plan + flashcards (student, per course offering).** `POST /api/courses/:id/study-plan`
(`authorize("student")` + `assertCourseAccess`, so a non-enrolled student or any teacher gets 403)
in the new `studyPlanController.js`. It takes the student's course-scoped weak topics from
`computeAnalyticsForStudent(studentId, { courseOfferingId })` (max 3, the "Untagged" bucket
skipped since there's nothing to retrieve for it), retrieves the top lecture chunks per topic via
the existing RAG pipeline (`chatController.buildCourseChunks`, now exported, +
`ragEngine.selectRelevantChunksSemantic`, which degrades to keyword overlap without embeddings),
and calls the new provider method `generateStudyPlan({ context, topics })` through
`callWithFailover`. With no weak topics, it sends a round-robin sample of chunks across every
material and `topics: []`, and the AI builds a light "revision" set instead (the response's `mode`
is `"weak_topics"` or `"revision"`, with a `note` saying which). The context is lecture excerpts
plus material titles only, never the student's name/email (a test checks this). The output is
sanitized server-side: at most 3 entries, `revisionMaterials` kept only if they match a real
material title in the course (case-insensitive, returned in their real spelling), and 0–5
non-empty flashcards. A course with no readable material is a 400 before any AI call, and an AI
failure (including "not configured") is a 502. The plan is not persisted: regenerating is cheap
and always reflects the latest quiz results. All four providers implement `generateStudyPlan`
with JSON-schema structured output (Gemini `responseSchema`, the others strict
`response_format.json_schema`), and `buildStudyPlanPrompt` is byte-identical across all four (a
unit test asserts this). Frontend: the new "Study Plan" student nav item (`StudyPlan.jsx`, icon
`IconCards` in `DashboardShell`'s `NAV_ICONS`) has the same 220px course-picker sidebar as
`ChatBot.jsx`, a "Generate my study plan" / "Regenerate" button with a loading state, topic cards
(focus note, materials to revise, quiz-score badge), and flashcards that flip with CSS 3D. Each
flashcard is a real `<button>` with `aria-pressed`, so Enter/Space flip it.

**Streaming for Groq (and OpenAI/NVIDIA).** The new `services/ai/openaiCompatStream.js` holds the
one shared OpenAI-compatible SSE parser (`parseOpenAISse`: `data: {...}` lines, stops at
`data: [DONE]`, skips comments and malformed frames, throws on an in-stream `error` frame, and
yields ONLY `choices[0].delta.content`, never `reasoning` / `reasoning_content`) plus
`streamChatCompletion`, which throws on a non-2xx response before yielding anything so
`streamWithFailover` can still fail over. `groqProvider.js`, `openaiProvider.js` and
`nvidiaProvider.js` each gained a small `runChatStream` (its own body: Groq keeps
`reasoning_effort: "low"`, NVIDIA keeps `enable_thinking: false`) and `chatStream` /
`parentChatStream`, so the student and parent chatbots now stream token by token on the Groq
primary path too, not just on Gemini.

**Chatbot "New chat".** `DELETE /api/courses/:id/chat/messages` (`authorize("student")`, enrolled
only) deletes every `Message` in the caller's OWN `ChatSession` for that offering. The session is
looked up by `req.user._id`, never by an id from the request, and the session document itself is
kept, so the one-session-per-(student, course) model is unchanged. `ChatBot.jsx` has a "New chat"
button in the header with an inline "Clear this conversation? Yes, clear / Cancel" confirm step.

Tests: `tests/integration/studyPlanChat.test.js` (study-plan RBAC 403/401, the no-material 400,
the real "AI not configured" 502, revision-mode output sanitization, weak-topic retrieval plus the
PII check, and the clear-chat checks: only the caller's own messages are deleted, the session
survives, and teacher and non-enrolled users get 403), `tests/unit/studyPlanFailover.test.js`
(failover wiring for `generateStudyPlan`), and `tests/unit/openaiCompatStream.test.js` (SSE
parsing against fake bodies: split frames, CRLF, reasoning fields ignored, `[DONE]`, error frames;
Groq's `stream: true` request with `reasoning_effort: "low"`; and a check that the prompt is
byte-identical across providers). No live AI smoke test was run for this work because no
`GROQ_API_KEY` was available in that environment.

**Fixed: "Generate with AI" looked like it did nothing (user-reported).** `handleGenerate` in
`TeacherCourses.jsx` put the drafted questions into the New Quiz form's state, but that form stays
closed until "New Quiz" is clicked, so the drafts were invisible. It now opens the form, scrolls it
into view, prefills the title from the material name when empty, and shows "N questions generated,
review below". Drafts are merged like question-bank copies (replace an untouched blank question,
otherwise append) instead of overwriting questions the teacher already typed.

**Open-house readiness (local demo on one laptop).** `npm run demo` (backend) reseeds the local DB
via `scripts/seedDemo.js --yes` and then starts the server, so one command gives a clean demo and,
because the rate limiters are in memory, also clears any login lockout (stop the running server
first). `EMAIL_DISABLED=true` in `.env` makes `utils/sendEmail.js` log emails to the console even
when SMTP is configured, so visitors creating accounts with made-up addresses never send real mail
or burn the Brevo quota. The seeded admin is now "System Admin". Inter is bundled through
`@fontsource-variable/inter` (imported in `main.jsx`, `fontFamily.sans` starts with
"Inter Variable") instead of the Google Fonts `<link>`, so the UI looks the same offline; AI
features still need internet. Fixed `AdminCourses.jsx` showing no term name on offerings (it read
`o.term.name`, but `term` is a plain id; it now uses the flattened `termName`). Live browser check:
a teacher built a quiz from the question bank with both shuffle flags on, published it, and two
students got the same questions in different orders, with correct scoring and review highlighting.

**Teachers can change or extend deadlines.** New `PUT /api/assignments/:id` (Admin/owning Teacher
via `assertCourseManager`) edits `dueDate` (plus optional `title`/`description`). A deadline change
re-evaluates every existing submission's `isLate` against the NEW deadline (an extension clears the
flag for anyone who submitted before it; moving it earlier sets it again) and notifies every
enrolled student with the new `deadline_changed` Notification type; saving the same deadline sends
nothing. `quizController.updateQuizSettings` sends the same notification when a **published** quiz's
`availableUntil` changes (drafts stay silent). Frontend: a "Change deadline" calendar `IconButton`
on each assignment in `TeacherCourses.jsx` opens `components/DeadlineEditor.jsx` (datetime picker
plus +1 day / +3 days / +1 week, which extend from the current deadline or from now if it has
passed). Quiz close times were already editable through the existing quiz settings modal. Covered
by `tests/integration/assignmentDeadline.test.js`.

**Demo accounts moved to `@novva.demo`; mail to demo/test domains is never sent.** With real email
on for the open house (visitors creating accounts with their own address should get a real
credential email), every quiz publish, grade, deadline change or announcement would also email the
seeded demo students, whose addresses were on the real `ucp.edu.pk` domain: a possible real
inbox, bounces, and Brevo quota burned. `scripts/seedDemo.js` now seeds every account as
`<name>@novva.demo`, and `utils/sendEmail.js#isUndeliverable` logs instead of sending for
`novva.demo`, `example.com/org/net`, `test.local` and any domain in `EMAIL_SKIP_DOMAINS`, even
when SMTP is fully configured. Covered by `tests/unit/sendEmailSkip.test.js`.

**Parent portal expanded + Parent Links redesigned.** `ParentLink` gained `relation`
(`father|mother|guardian|other`, default `guardian`), set from the admin form and returned by
`my-children`. New `controllers/parentChildController.js` adds four parent-only, read-only endpoints,
each starting with the same `ParentLink.exists` check: `GET /api/parent-links/:studentId/attendance`
(per-course present/late/absent/excused counts, %, last 5 sessions; present+late count as attended,
same rule as `attendanceController`), `/assignments` (status graded / submitted / submitted_late /
missing / not_submitted; score and feedback only once `gradeStatus: "graded"`, never `aiDraft*`
fields, HITL), `/fees` (the child's challans + unpaid/overdue summary) and `/upcoming` (the child's
own calendar feed). `calendarController` was split into `computeUpcoming({ userId, isTeacher, days })`
plus the thin `getUpcoming` handler so the parent feed reuses the exact same logic.
`downloadFeeChallanPdf` also lets a parent linked to the challan's student download it.
Frontend: `ParentDashboard.jsx` nav is now Dashboard / Attendance / Assignments / Fees / Upcoming /
Novva Assistant (renamed from "AI Assistant") / Account Settings, all sharing the child picker; the views live in
`components/parent/ParentChildViews.jsx`, and Upcoming reuses `Calendar.jsx` through new
`load`/`title` props. `AdminParentLinks.jsx` was rebuilt: stat cards (parents, linked students,
students without a parent, parents without a child), type-to-search pickers instead of long
selects, a relation select, parents grouped into cards with their children as rows, a confirm step
before unlinking, a list search, and a "Students Without a Linked Parent" chip list that fills the
form. No privacy switch, email alerts or teacher messaging (deliberately out of scope). Covered by
`tests/integration/parentPortal.test.js` (8 tests). Note for live demos: Internet Download Manager
(IDM) intercepts PDF responses at the network level, so every in-browser PDF download (challans,
slips, materials) fails while IDM runs. Not a code bug: close IDM before demoing.

**Advisor role removed entirely (user decision: not needed).** Deleted `AdvisorLink` (model,
`advisorLinkController.js`, `advisorLinkRoutes.js`, the `/api/advisor-links` mount),
`AdvisorDashboard.jsx`, `AdminAdvisorLinks.jsx`, `api/advisorLinks.js`, the `/advisor` route, the
admin "Advisor Links" nav item, and `advisor` from `User.role`'s enum, `createUser`'s
`VALID_ROLES`, the bulk-CSV role list, the Create User form and `seedDemo.js`. The degree audit
and transcript stay (student-only now). The "University-oriented item 5" and "item 8" notes above
describe the advisor as built at the time; that part no longer exists. `rbac.test.js` now checks
that `role: "advisor"` is rejected (400) and `/api/advisor-links` is gone (404).

**App font switched from Inter to Google Sans.** `@fontsource-variable/google-sans` (OFL-1.1,
weights 400-700) replaces `@fontsource-variable/inter` (uninstalled): imported in `main.jsx`, and
`tailwind.config.js`'s `fontFamily.sans` now starts with "Google Sans Variable". Still bundled, so the
UI looks the same offline. The two `font-extrabold` (800) uses render at 700, the font's maximum.

---

## Sprint Plan (2 weeks each)

| Sprint | Focus | Status |
|---|---|---|
| 1 | Foundation, DB schemas, repo setup | ✅ Done |
| 2 | Auth: JWT, bcrypt, RBAC, credential email | ✅ Done |
| 3 | Courses, CSV enrollment, file upload (local disk for now) | ✅ Done |
| 4 | RAG Engine core (pdf-parse, chunking, OpenAI API) | ✅ Done |
| 5 | AI quiz generation, JSON enforcement, publish | ✅ Done |
| 6 | AI grading + HITL approval panel | ✅ Done |
| 7 | AI chatbot + timed quiz + auto-save | ✅ Done |
| 8 | Fee challan / salary slip PDF generation | ✅ Done |
| 9 | Analytics dashboard, regression testing, polish | ✅ Done (analytics dashboard shipped; regression/polish pass still open-ended) |

---

## Coding Conventions to Follow

- Every new backend feature: Model → Controller → Route, wired with
  `protect` + `authorize` exactly like `userRoutes.js`
- Every controller wrapped in `express-async-handler` (see existing pattern)
- Standard response shape everywhere: `{ success: true/false, data/message }`
- Never store secrets in code — always `.env`, never commit `.env` (already gitignored)
- Run `npm audit` after adding any new package — keep it at 0 vulnerabilities
  (we already had to patch nodemailer and bump vite/react-router-dom for this)
- Match error handling style in `errorMiddleware.js` for Mongoose duplicate
  keys, validation errors, and cast errors

---

## Full Reference Documents

If deeper detail is needed on any topic (API contracts, ER diagram, full
test case list, quality attributes, deployment plan), check `docs/` in this
repo if present, or ask the user to paste the relevant section from the
Phase 2 SDS — they have the complete document.
