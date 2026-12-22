# Novva LMS — Full Project Context for Writing the FYP Phase 3 Document

> **To the Claude reading this:** I'm writing the **Phase 3 document** for my Final Year Project.
> This file is the complete, code-verified state of the implemented system as of **29 Nov 2026**.
> Phase 1 (proposal) and Phase 2 (SDS: requirements, design, ER diagram, sprint plan) are already
> submitted. Phase 3 should document the **implementation, testing, results, deployment, and
> conclusion**, staying consistent with the Phase 2 design and clearly marking where the
> implementation went *beyond* or *deviated from* Phase 2. Please ask me for my university's Phase 3
> template/headings and my Phase 2 SDS if you need their exact structure. Don't invent test
> results, metrics, or numbers that aren't in this file. Where something is missing, such as
> a measured workload-reduction figure, say so and ask me.

---

## 1. Project Identity

| Item | Value |
|---|---|
| Title | **Novva LMS — An AI-Powered Learning Management System** |
| Institution | University of Central Punjab (UCP) |
| FYP Group | S26SE010 |
| Supervisor / Product Owner | Prof. Khizer Hayat |
| Methodology | Agile Scrum, 9 sprints × 2 weeks, 11 user stories / 47 story points |
| Codebase size | ~17,300 lines of JS/JSX (backend + frontend, excluding dependencies) |

**Problem statement.** Traditional LMSs are passive file repositories. Instructors still spend most of
their assessment time writing quizzes and grading by hand, and students get no personalised help or
insight into their weak areas.

**Solution.** Novva puts AI directly into the academic cycle:
1. Teachers generate quizzes automatically from uploaded lecture files (RAG).
2. AI *drafts* subjective grades, but **a teacher must approve every grade** (Human-in-the-Loop, HITL).
3. Students get a chatbot ("Novva Assistant") that answers **only** from their course material (RAG).
4. Students (and their parents) get analytics that identify weak topics.

**Stated objective (from SDS):** cut instructor assessment workload by **60%** while keeping
teachers in full control of final grades.
⚠️ *This 60% figure has NOT yet been formally measured. Phase 3 should present it as a target with a
proposed or partial evaluation method, not as an achieved result, unless I provide measured data.*

---

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 6, Tailwind CSS 3, React Router 7, Axios, Tabler Icons, Inter font |
| Backend | Node.js, Express 4 (MVC), express-async-handler |
| Database | MongoDB with the Mongoose 8 ODM (local in development, MongoDB Atlas in the demo deploy) |
| Auth | JWT (7-day expiry), bcrypt (10 salt rounds), RBAC middleware |
| AI (LLM) | Google Gemini (primary, `gemini-3.6-flash`), OpenAI GPT-4o (swap-ready), NVIDIA NIM Nemotron (automatic fallback) |
| AI (embeddings) | Gemini `gemini-embedding-001`, used for semantic retrieval |
| File parsing | `pdf-parse` v2 (PDF), `mammoth` (DOCX), `jszip` (PPTX XML extraction), plain UTF-8 (TXT) |
| PDF generation | `pdfkit` (fee challans and salary slips) |
| Email | Nodemailer over SMTP (Brevo relay, STARTTLS on port 587) |
| File uploads | Multer (20 MB max), stored on local disk (`backend/uploads/`); S3/Cloudinary migration deferred |
| Deployment | Render (Blueprint `render.yaml`): Node web service + static frontend site, MongoDB Atlas |
| Version control | Git + GitHub, feature-branch-per-sprint (`worktree-*` branches) |

---

## 3. Architecture

**Layered N-tier** (as designed in Phase 2):

```
Presentation (React + Tailwind)
        ↓ REST/JSON (+ NDJSON streaming for chat)
Business Logic (Node + Express, MVC: routes → middleware → controllers → models)
        ↓                                   ↓
Data (MongoDB, local file storage)    External AI Service Layer (services/ai/)
                                         ├─ geminiProvider.js
                                         ├─ openaiProvider.js
                                         ├─ nvidiaProvider.js
                                         ├─ embeddings.js
                                         └─ index.js  (ordered failover chain)
```

**Request pipeline for every protected route:** `protect` (JWT verify) → `authorize(...roles)`
(role check) → controller. RBAC is enforced at the middleware level, never left to the UI.

**AI provider abstraction.** Every provider implements the same contract: `generateQuiz`, `chat`,
`chatStream`, `gradeSubjective`, `parentChat`, `parentChatStream`. `AI_PROVIDER_CHAIN` (e.g.
`gemini,nvidia`) is tried left to right. Any failure (rate limit, server error, malformed JSON) moves
to the next provider automatically. Controllers never know which provider answered. For streaming,
failover is only allowed *before the first token is sent*, so on-screen text is never corrupted.
Embeddings are deliberately **excluded** from failover: vectors from different models can't be
compared with each other.

---

## 4. Roles & Access Control (7 roles)

| Role | Scope |
|---|---|
| `admin` | Full control: users, catalog, terms, offerings, finance, parent/advisor links, departments, programs |
| `teacher` | Only their own course offerings: materials, quizzes, assignments, attendance, grading, final grades |
| `student` | Only courses they're enrolled in: materials, quizzes, chatbot, assignments, analytics, transcript, registration, degree audit |
| `parent` | Only students explicitly linked via `ParentLink`: analytics + AI assistant |
| `registrar` | Terms, catalog, offerings, enrollment. **No** user management or fee/salary data |
| `hod` (Department Head) | Read-only report for **their own department only** |
| `advisor` | Transcript, registration and degree audit for **linked advisees only** (`AdvisorLink`) |

Shared helpers `assertCourseAccess` / `assertCourseManager` (`utils/courseAccess.js`) apply
per-offering ownership checks on top of role checks. Boundaries were tested directly through the
API: cross-teacher access, a non-enrolled student, no token, a student tampering with another
student's attempt, a parent with an unlinked child, a HOD with another department, and an advisor
with an unlinked student. All returned 401/403 as expected.

---

## 5. Core AI Design Principles

### 5.1 RAG (Retrieval-Augmented Generation)
The LLM is never called with a raw user question. The pipeline:
1. Extract text from the material (PDF/DOCX/PPTX/TXT).
2. Split it into ~500-token overlapping chunks.
3. Select the relevant chunks. **Semantic retrieval:** cosine similarity between Gemini embeddings
   computed once at upload time (threshold 0.5). Chunks without a stored vector fall back to
   keyword-overlap scoring, and if the embedding API is down the whole step degrades to keyword
   scoring. It never fails outright.
4. Inject the chunks into the prompt as labelled context sections.
5. Use a strict system prompt: *"Answer only from the provided context. If the answer is not in the
   context, reply: 'I do not have enough context from the uploaded material.'"*

If no context exists at all, the refusal is returned **without calling the AI** (zero cost,
correct by construction).

Context sections used by Novva Assistant: LECTURE EXCERPTS, REQUESTED MATERIAL(S) (full text when a
material is named by title), COURSE MATERIALS (title list), ASSIGNMENT EXCERPTS, REQUESTED
ASSIGNMENT(S), ASSIGNMENTS (titles + due dates), YOUR PERFORMANCE (the student's course-scoped
analytics).

**Evidence that semantic retrieval beats keyword matching.** A paraphrased question that shared zero
exact words with the recursion chunk got **0 results** with keyword retrieval, which would have
produced a refusal. Semantic retrieval ranked the correct chunk first (cosine 0.764 vs 0.568 / 0.530
for the unrelated chunks). The test was repeated end-to-end through the real upload and chat
endpoints.

**Citation accuracy.** Sources are attributed by embedding the *answer* and keeping only chunks
within 0.15 of the best match and above an absolute floor of 0.65. This fixed a misattribution bug
where a material was cited merely because it matched the question.

### 5.2 HITL (Human-in-the-Loop) — non-negotiable
`AI drafts score + justification → stored as pending → teacher reviews → teacher approves/overrides →
only then final.` There is no auto-publish path anywhere. It applies to:
- subjective quiz answers (`Answer.aiDraftScore` vs `Answer.score`)
- assignment submissions (`AssignmentSubmission.aiDraftScore` vs `score`)
- final course grades (`Grade`: system-computed percentage draft vs teacher-finalized value; only finalized grades reach the transcript)
- AI-generated quiz questions (returned as an unsaved draft the teacher edits before saving)

AI grading runs **in the background after the HTTP response is sent** (~20 s for Gemini), so students
never wait for it. Live proof: the AI drafted 5/5, the teacher overrode it to 4/5, and only 4/5
became final. The same was shown for assignments (AI 10/10, teacher 9/10).

**Rubric-guided grading (optional, per question or assignment):** the teacher can let the AI grade
against a model answer by key-point coverage, not exact wording. This was validated with an invented
"Zorblatt normalization" concept the AI couldn't know from training: the justification named the
fake stages only when the rubric was on.

### 5.3 PII Stripping
No student name, email or registration number is ever sent to an AI provider. Only academic content
is sent. The parent chatbot's context is built from analytics with no identifiers, and its prompt
additionally forbids naming the child ("your child" only).

### 5.4 Answer-key protection
`Question.correctOptionIndex`, `explanation` and `modelAnswer`, plus `Assignment.modelAnswer`, are
`select: false` in the schema (the same pattern as `User.passwordHash`). A student can only see them
through `GET /api/attempts/:id/review` **after submitting**. The quiz time limit is enforced
**server-side**, not just by the countdown.

---

## 6. Product Backlog — Status

| ID | User Story | Epic | Pts | Sprint | Status |
|---|---|---|---|---|---|
| US-01 | Admin creates accounts, bcrypt + credential email | EP01 | 2 | 2 | ✅ |
| US-02 | JWT login, role-based redirect | EP01 | 2 | 2 | ✅ |
| US-03 | Admin creates courses, CSV bulk enrollment | EP02 | 3 | 3 | ✅ |
| US-04 | Teacher uploads lecture files (20 MB max) | EP03 | 3 | 3 | ✅ |
| US-05 | Teacher generates AI quiz via RAG | EP04 | 8 | 4–5 | ✅ |
| US-06 | Teacher reviews/approves AI grades (HITL) | EP05 | 5 | 6 | ✅ |
| US-07 | Student uses context-aware AI chatbot | EP06 | 8 | 7 | ✅ |
| US-08 | Student attempts timed quiz, 30 s auto-save | EP06 | 5 | 7 | ✅ |
| US-09 | Admin generates fee challan PDF | EP07 | 3 | 8 | ✅ |
| US-10 | Admin generates salary slip PDF | EP07 | 3 | 8 | ✅ |
| US-11 | Student views performance analytics | EP08 | 5 | 9 | ✅ |

**All 47 / 47 story points delivered.**

---

## 7. Features Delivered Beyond the Phase 2 Backlog

Present these as scope extensions (a strength) and justify each one.

**Platform & account**
- Self-service Account Settings (edit name, change password; the current password is required).
- Forgot/reset password: SHA-256-hashed single-use token, 1-hour expiry, response that doesn't reveal whether an email exists.
- Notifications, in-app (bell, unread badge, 30 s poll) and email, for: quiz published, quiz fully graded, fee challan issued, salary slip issued. Email is fire-and-forget so it never blocks the action that triggered it.
- Real SMTP email delivery (Brevo), including a transport bug fix (STARTTLS vs implicit TLS).

**Content & assessment**
- Uploads extended to PDF, PPTX, DOCX, TXT (all text-extractable) plus JPG, PNG, ZIP (stored, not extracted).
- **Real file-type validation by magic bytes** (`%PDF`, JPEG `FFD8FF`, PNG signature, ZIP `PK`, OOXML internal structure for DOCX/PPTX, a null-byte heuristic for TXT), so a renamed file is rejected.
- Upload-time extraction check, which flags materials with no readable text (for example image-only scans).
- Replace a material in place (same ID, citations and links keep working).
- Manual and AI quiz creation into the same schema; MCQ + subjective question types; optional topic tags.
- AI quiz generation with **explanations** per question and **model answers** for subjective questions; a post-submission "Review My Answers" screen.
- **Assignments epic:** teacher posts a document with a deadline and max score; student uploads a response; late submissions are accepted but flagged; resubmission is allowed until graded; AI-drafted HITL grading; the chatbot can also answer about assignments.
- **Attendance epic:** teacher-marked per class session, defaulting to present, bulk update; the student sees their own percentage with a warning below 75%.

**AI quality**
- Streaming chatbot replies (NDJSON, first token in ~4 s instead of ~20 s for a full reply).
- Semantic embedding retrieval with a graceful keyword fallback.
- Citation-accuracy fix.
- Tutoring-style prompt: worked examples or analogies for conceptual questions, plain answers for factual lookups.
- Automatic multi-provider failover (Gemini → NVIDIA Nemotron), verified by deliberately breaking the Gemini key.

**Parent portal (new role)**
- Admin links a parent to a student; the parent sees the same analytics as the child; an AI assistant (streaming) answers from the child's performance only, with suggestions for supporting the child at home.

**University-oriented roadmap (8 items, all built)**
1. **Catalog Course vs. CourseOffering split** (course + term + teacher + section). The highest-risk refactor, since it rewrote the RBAC gate used by nearly every route.
2. **Academic Terms** (date range, active flag, registration window).
3. **Self-service registration** with seat capacity (race-safe atomic `findOneAndUpdate` with `$expr`, no transactions needed), prerequisites (requires a passing finalized grade), and drop.
4. **GPA & transcripts**: credit hours, 4.0 scale with +/- grades (A ≥93 = 4.0, A- ≥90 = 3.7, B+ ≥87 = 3.3, B ≥83 = 3.0, B- ≥80 = 2.7, C+ ≥77 = 2.3, C ≥73 = 2.0, C- ≥70 = 1.7, D ≥60 = 1.0, F <60 = 0.0), per-term and cumulative credit-weighted GPA, teacher-finalized grades only.
5. **Narrower roles:** Registrar, Department Head (department report), Advisor (advisee transcript, registration, degree audit).
6. **Scheduling conflict detection:** weekly time slots per offering; teacher double-booking blocked at creation; student clashes blocked at registration and shown as a reason in the UI. Back-to-back slots are correctly *not* treated as clashes. Automatic timetable generation was deliberately out of scope.
7. **Fee automation:** `FeeStructure` per term (per-credit-hour rate + fixed fees); bulk challan generation from registrations; idempotent, so re-running never double-bills. Verified: 12 credit hours × Rs 8,000 + Rs 5,000 = Rs 101,000, an exact match.
8. **Degree audit:** `Program` with a fixed list of required courses, total credit hours, and a minimum graduation GPA. Shows completed/remaining courses, earned credits (passing grades only), academic standing (Good / Probation < 2.0 / Suspension < 1.0), and ready-to-graduate status.

**Frontend / UX**
- Ground-up redesign built directly from the 7 high-fidelity prototypes (`design-system/*.html`: Login, Admin/Teacher/Student Dashboards, Quiz Attempt, AI Chatbot, Performance Analytics).
- Shared component library (`components/ui/`: Badge, Button, Card, StatCard, Tabs, CourseCard, IconButton, EmptyState, LoadingState, SearchInput).
- Full-screen timed quiz with a question navigator, submit-confirmation modal, and an animated score ring.
- Split-view Grade Approvals; course-filtered analytics with a hand-drawn SVG score-trend chart.
- **Fully mobile-responsive** (off-canvas sidebar below the `lg` breakpoint, responsive grids, scrollable tabs), verified at 390 px width.
- Client-side live search on every list that grows (users, grade approvals, challans, slips, offerings, materials, assignments, attendance and grade rosters).

---

## 8. Database — 27 MongoDB Collections

`Users, Courses, Terms, CourseOfferings, Enrollments, Materials, Quizzes, Questions, QuizAttempts,
Answers, ChatSessions, Messages, FeeChallans, FeeStructures, SalarySlips, ParentLinks,
ParentChatSessions, ParentMessages, Notifications, AttendanceSessions, AttendanceRecords,
Assignments, AssignmentSubmissions, Grades, Departments, AdvisorLinks, Programs`

**Deviation from Phase 2:** Phase 2 had `Course` owned directly by a teacher. In the implementation,
`Course` is a pure catalog entry (title, code, description, creditHours, prerequisites, department),
and the taught instance is a `CourseOffering`. Enrollments, Materials, Quizzes, Assignments,
AttendanceSessions and ChatSessions all reference `courseOffering`.

Key relationships:
- CourseOffering → Course, Term, Teacher (User); has an embedded `schedule[]` of `{dayOfWeek, startTime, endTime, room}`
- CourseOffering → many Enrollments, Materials, Quizzes, Assignments, AttendanceSessions, Grades
- Quiz → many Questions, many QuizAttempts → many Answers
- Assignment → many AssignmentSubmissions
- AttendanceSession → many AttendanceRecords
- ChatSession → many Messages (`sources` → Material)
- ParentLink / AdvisorLink: join collections (User ↔ student User)
- Program → required Courses; User (student) → Program; User (hod) → Department; Course → Department
- FeeStructure → Term; FeeChallan → student, optional Term

Key unique indexes: `Users.email`; `Enrollments(student, courseOffering)`;
`QuizAttempts(quiz, student)`; `AttendanceRecords(session, student)`;
`AssignmentSubmissions(assignment, student)`; `Grades(student, courseOffering)`; `FeeStructures.term`.

Design conventions: secrets/answer keys use `select: false`; derived values are never stored
(`SalarySlip.netSalary` is a virtual); auto-numbered challans (`CH-<year>-<seq>`); materials and
assignments store `embeddings[{chunkIndex, text, vector}]`.

---

## 9. REST API (22 route groups, all under `/api`)

| Group | Endpoints (method path → roles) |
|---|---|
| auth | POST /login, /forgot-password, /reset-password (public); GET/PUT /me, PUT /me/password (any authenticated user) |
| users | POST / (admin); GET / (admin, registrar); PUT /:id (admin) |
| courses | POST / (admin, registrar); GET / (role-scoped "my courses"); GET /catalog; GET /:id; POST /:id/enroll/csv; GET /:id/enrollments; POST/GET /:id/materials; POST /:id/quizzes, /:id/quizzes/generate; GET /:id/quizzes; GET/POST /:id/chat/messages (student, streaming); POST/GET /:id/attendance; POST/GET /:id/assignments; GET /:id/grades, PUT /:id/grades/:studentId (admin, teacher) |
| materials | GET /:id/download; PUT /:id/replace; DELETE /:id |
| quizzes | GET /:id; PUT /:id/publish; POST /:id/attempts (student, start/resume); GET /:id/attempts (teacher) |
| attempts | PUT /:id/answers (autosave); POST /:id/submit; GET /:id/review (student) |
| grading | GET /pending; PUT /:id (admin, teacher) |
| assignments | GET /:id/download; POST /:id/submit (student); GET /:id/submissions; GET /submissions/:id/download; PUT /submissions/:id (grade) |
| attendance | GET/PUT /sessions/:sessionId (admin, teacher) |
| analytics | GET /me[?courseId=] (student) |
| transcript | GET /me (student) |
| degree-audit | GET /me (student) |
| registration | GET /offerings; POST/DELETE /offerings/:id (student) |
| terms | POST / (admin, registrar); GET / |
| offerings | POST / (admin, registrar) |
| departments | POST / (admin); GET / ; GET /:id/report (admin, own-dept hod) |
| programs | POST/GET / (admin) |
| fee-challans | POST/GET /structures; POST /generate; POST /; GET / (role-scoped); PUT /:id/status; GET /:id/pdf |
| salary-slips | POST / (admin); GET / (role-scoped); GET /:id/pdf |
| parent-links | GET /my-children; GET /:studentId/analytics; GET/POST /:studentId/chat/messages (parent); POST/GET/DELETE (admin) |
| advisor-links | GET /my-advisees; GET /:studentId/transcript, /registration, /degree-audit (advisor); POST/GET/DELETE (admin) |
| notifications | GET /; PUT /read-all; PUT /:id/read (any authenticated user, self only) |

Standard response shape: `{ success: true|false, data | message }`. Centralised error middleware maps
Mongoose duplicate-key, validation, cast and Multer errors to clean 400s.

---

## 10. Frontend Screens (33 pages)

- **Public:** Login, ForgotPassword, ResetPassword
- **Admin:** Overview, Manage Users, Courses (Terms → Catalog → Offerings with schedule builder), Fee Challans (fee structure + auto-generate + manual), Salary Slips, Parent Links, Advisor Links, Departments, Programs, Account Settings
- **Teacher:** Overview, My Courses (tabs: Materials, Assignments, Quizzes, Attendance, Results, Grades), Grade Approvals, Account Settings
- **Student:** Overview, My Courses (tabs: Materials, Assignments, Quizzes), Quiz Attempt (full-screen), Novva Assistant (chatbot), My Results, Analytics, Attendance, Transcript, Register, Degree Audit, Account Settings
- **Parent:** child analytics + AI Assistant
- **Registrar:** reuses the admin Courses page
- **HOD:** Department Report
- **Advisor:** My Advisees (transcript, registration, degree audit)

Design system: navy `#1F3864`, blue `#2E75B6`, page `#F4F6F9`, Inter font, Tabler icons (no emoji),
8 px cards, 4 px inputs, 200 px dark-navy sidebar.

---

## 11. Sprint History

| Sprint | Focus | Outcome |
|---|---|---|
| 1 | Foundation, DB schemas, repo setup | ✅ |
| 2 | Auth: JWT, bcrypt, RBAC, credential email | ✅ |
| 3 | Courses, CSV enrollment, file upload | ✅ |
| 4 | RAG engine core (pdf-parse, chunking, AI layer) | ✅ |
| 5 | AI quiz generation, JSON-schema enforcement, publish | ✅ |
| 6 | AI grading + HITL approval panel | ✅ |
| 7 | AI chatbot + timed quiz + auto-save | ✅ |
| 8 | Fee challan / salary slip PDFs | ✅ |
| 9 | Analytics, polish | ✅ analytics + 2 polish passes + full redesign; formal regression testing still open |
| Post-backlog | Parent portal, notifications, attendance, assignments, university roadmap (8 items), AI-quality initiative (6 parts), mobile responsiveness, search | ✅ |

Git history: started 2 Sep 2026, feature branch per sprint, merged into `master`.

---

## 12. Testing & Verification (what was actually done)

**Automated suite (added 29 Nov 2026):** Jest 29 + Supertest 7, `backend/tests/`, run with
`npm test`. **110 tests in 11 suites, all passing.** That's 52 unit tests across 6 suites (gradeScale, scheduleConflict,
ragEngine + embeddings, verifyFileSignature, AI failover, PII/privacy) and 58 integration tests across 5 suites (auth,
RBAC, quiz→attempt→HITL, term→offering→registration, grades→transcript→degree audit + fee automation).
Integration tests hit the real Express app and a real isolated MongoDB database (`novva-lms-test`);
AI keys are blanked so the suite is offline and deterministic. The suite caught one real bug on its
first run: `createTerm` dropped the registration-window fields, so terms created in the admin UI
could never open registration. It was fixed and is now covered by a regression test. The same pass upgraded
nodemailer 9→10 (verified with a live SMTP handshake) and pinned `qs`, which brought production
`npm audit` to 0 vulnerabilities (from 7, including 1 critical).

**Earlier manual verification (before the automated suite).** Each feature was verified by:
1. **API-level testing** (curl / scripts) against a **real local MongoDB**, not mocks, with exact assertions;
2. **End-to-end browser testing with Playwright**, clicking through as each role and checking for zero console errors;
3. **Live AI calls** against real Gemini/NVIDIA endpoints, not stubbed;
4. **Deliberate negative and adversarial tests** for every RBAC boundary and edge case.

Representative test cases you can turn into a test-case table (ID / description / steps / expected / actual / pass):

| Area | Test | Result |
|---|---|---|
| Auth | Valid login redirects by role; invalid credentials give a generic error | Pass |
| Auth | Wrong current password on change-password returns 400, not 401 (bug found & fixed: a 401 triggered forced logout) | Pass after fix |
| Auth | Reset token works once, rejected on reuse, expires after 1 h | Pass |
| RBAC | Student token on a teacher/admin route → 403; no token → 401 | Pass |
| RBAC | Teacher accessing another teacher's offering roster/materials → 403 | Pass |
| RBAC | Parent with an unlinked student → 403 with no AI call made | Pass |
| RBAC | HOD with another department → 403; advisor with an unlinked student → 403 | Pass |
| Upload | Text file renamed `.pdf` → rejected; real PDF accepted | Pass |
| Upload | Real DOCX renamed `.pptx` → rejected (checks OOXML structure) | Pass |
| Upload | Binary renamed `.txt` → rejected (null-byte check) | Pass |
| Upload | Empty/image-only file → accepted with a "no readable text" warning | Pass |
| Quiz | Student API response never contains `correctOptionIndex`/`explanation`/`modelAnswer` before submission | Pass |
| Quiz | Time limit enforced server-side on autosave | Pass |
| Quiz | Review endpoint reveals the answer key only after submission; another student → 403 | Pass |
| AI Quiz | Generated MCQs accurate and correctly answer-keyed against the source PDF; mixed MCQ/subjective with explanations | Pass |
| HITL | AI drafts 5/5, teacher overrides to 4/5, final = 4/5 | Pass |
| HITL | Assignment AI 10/10, teacher 9/10, student sees 9/10 | Pass |
| Rubric | Fabricated-concept test: justification names rubric points only when the rubric is ON | Pass |
| Chatbot | Off-topic question ("capital of France") → exact refusal string | Pass |
| Chatbot | Paraphrase with zero keyword overlap answered correctly via embeddings (keyword method returned 0 results) | Pass |
| Chatbot | Streamed output byte-identical to the persisted message; first token in ~4 s | Pass |
| Chatbot | Materials-listing answer no longer falsely cites a material (citation fix) | Pass after fix |
| Failover | Broken Gemini key → NVIDIA Nemotron serves the request transparently | Pass |
| Finance | Challan PDF downloadable only by admin or the owning student (populated-ref comparison bug found & fixed) | Pass after fix |
| Fee auto | 12 credit hours × 8,000 + 5,000 = Rs 101,000; rerun skips all (idempotent) | Pass |
| Registration | Missing prerequisite → blocked; capacity-1 offering full for a second student, frees on drop | Pass |
| Schedule | Overlapping teacher slot rejected; back-to-back slots accepted; student clash blocked | Pass |
| GPA | 85% → B → term GPA 3.00 (3 credit hours) | Pass |
| Degree audit | Finalizing the last required course flips `readyToGraduate` to true | Pass |
| Responsive | 390 px width, all roles: zero horizontal overflow, zero console errors | Pass |

**Real bugs found during testing (good material for a "challenges" section):**
- Wrong-password 401 collided with the global logout interceptor → changed to 400.
- Populated Mongoose ref compared against a raw ObjectId → PDF access always denied → unwrap `._id`.
- SMTP `secure: true` hardcoded → failed on port 587 → derived from the port.
- Brevo silently dropped mail from an unverified sender (SMTP said `250 OK`) → verified sender identity.
- `createCourse` silently ignored `prerequisites` and `creditHours` → fixed destructuring.
- Stale unique index after the field rename (`course` → `courseOffering`) caused duplicate-key errors → dropped the old indexes.
- Gemini model retirements (`gemini-2.0-flash`, `text-embedding-004`) → made the models configurable via env vars.
- "Week 1 Slides" title references weren't matched by content retrieval → title-matching (`findMentionedMaterials`).
- Tailwind JIT can't see runtime-built class names → switched to an inline style.
- Course card needed two clicks to open → threaded the course ID through navigation state.

---

## 13. Deployment

- **Demo:** Render Blueprint (`render.yaml`): `novva-lms-backend` (Node, free plan, health check `/api/health`) + `novva-lms-frontend` (static Vite build with an SPA rewrite) + MongoDB Atlas.
- Secrets live only in environment variables (`.env` is gitignored): `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, SMTP credentials, etc.
- White-label: institution name, address and contact come from env vars (UCP is the default), used in PDFs.
- Admin bootstrap: `npm run seed:admin`.

---

## 14. Known Limitations & Honest Gaps (use for "Limitations" and "Future Work")

1. **Test coverage is backend-only.** 110 Jest/Supertest tests cover the API. There are no automated frontend/UI tests yet, and no CI pipeline. Future work: Playwright E2E in CI, React component tests, a coverage report.
2. **The 60% workload-reduction target hasn't been measured.** It needs a timed comparison study (manual vs AI-assisted quiz creation and grading) or a teacher survey.
3. **Uploaded files use local disk.** Render's free tier has no persistent disk, so uploads are lost on redeploy. Future work: S3/Cloudinary (the `fileUrl` field is already named for this).
4. **Security hardening still to do:** no login/forgot-password rate limiting, no `helmet` security headers, no schema-based request validation. (Production dependencies are at 0 npm-audit vulnerabilities as of 29 Nov 2026.)
5. **Gemini free-tier latency** (~20 s per non-streamed call); mitigated with streaming and background grading.
6. **Semantic retrieval is brute-force cosine similarity in Node.** That's fine at course scale; a vector index (Atlas Vector Search) is needed at university scale.
7. **Older materials uploaded before embeddings existed** use keyword retrieval until they're re-uploaded (deliberately not backfilled).
8. **No OCR** for image-only PDFs or photos; they're stored but not readable by the AI.
9. **Scope deliberately excluded:** automatic timetable generation, electives and transfer credit in degree audit, HOD approval workflows, multi-tenant SaaS (the design is white-label single-tenant).
10. **Grading scale fixed** at the standard 4.0 bands, not configurable per institution.

---

## 15. Future Work Ideas

Automated testing + CI/CD; a measured workload study; cloud file storage; OCR for scanned material;
Atlas Vector Search; rate limiting and security headers; a configurable grading scale; LTI/SSO
integration with the university's systems; a mobile app; plagiarism detection on assignment
submissions; AI-generated personalised study plans per weak topic; discussion forums; video lecture
transcription feeding the RAG pipeline.

---

## 16. Suggested Phase 3 Outline (adapt to the university template)

1. Introduction (recap of problem, objectives, scope; what changed since Phase 2)
2. Implementation
   - Development environment & tools
   - System architecture as implemented
   - Module-wise implementation (Auth/RBAC, Course/Offering, Materials & RAG, AI Quiz, HITL Grading, Chatbot, Analytics, Finance, Parent Portal, Attendance, Assignments, Registration/GPA/Degree Audit)
   - Key algorithms (chunking + semantic retrieval, failover chain, atomic seat reservation, schedule-overlap check, GPA, degree audit)
   - Database implementation (27 collections, indexes, deviations from the Phase 2 ER diagram)
   - API summary
   - User interface (screenshots per role; I will supply these)
3. Testing
   - Strategy (manual API + E2E browser + live AI + adversarial RBAC)
   - Test cases table
   - Bugs found & resolved
4. Results & Evaluation (feature completion 47/47 + extensions; AI quality evidence; the 60% target, measured or pending)
5. Deployment
6. Challenges & Lessons Learned
7. Limitations
8. Conclusion & Future Work
9. References / Appendices (user manual per role, env variables, API list)
