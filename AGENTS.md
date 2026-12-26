# Novva LMS: Full Project Context (for AI coding agents)

Read this file completely before changing anything. Then read
`docs/DEVELOPMENT_CONTINUATION.md` for the current state of work and open items.
`CLAUDE.md` is the long historical log of every change and why it was made; use it when you
need the detailed reasoning behind a feature (search it by feature name).

---

## 1. What the project is

**Novva LMS** is an AI-powered Learning Management System built as a Final Year Project at the
University of Central Punjab (UCP), Lahore, Faculty of IT & CS.

- **FYP Group:** S26SE010
- **Advisor / Product Owner:** Muhammad Khizer Hayat
- **Team** (pair programming on one machine; all commits come from the GitHub account `asad1git`):
  - M. Abdul Rahman Asad (L1F23BSSE0151): backend
  - Ahsan Malik (L1F22BSSE0147): frontend
  - Arma Sajjad (L1F22BSSE0343): documentation
- **Repository:** https://github.com/asad1git/NovvaLMS
- **Working branch:** `feature/phase3-testing` (all current work). `main` is the PR target.
- **Tagline (poster):** "The LMS that learns your course."

Core idea: unlike a passive LMS, AI is built into the academic cycle:
- Teachers generate quizzes from uploaded lecture files (AI drafts, teacher reviews before saving).
- AI drafts grades for written answers, but **a teacher must approve every grade** (HITL).
- Students get "Novva Assistant", a chatbot that answers **only** from their course material (RAG),
  with source citations.
- Students get Analytics (weak topics) and an AI Study Plan with flashcards.
- Parents get a portal for their linked child.

Target claim: reduce instructor assessment workload by 60% while keeping teachers in control.

---

## 2. Non-negotiable rules (never violate)

1. **HITL grading.** AI never publishes a grade. Flow is always: AI draft (`aiDraftScore`,
   `aiDraftJustification`) → stored as pending → teacher reviews → teacher saves `score`/`feedback`
   → only then is it final. No "auto-publish AI grade" shortcut, not even for tests. Students and
   parents must never see AI drafts.
2. **RAG only.** Never send a raw student question to the LLM without lecture context. Extract →
   chunk → select relevant chunks → inject as context → strict system prompt ("answer only from
   the provided context; otherwise refuse"). Off-topic questions must be refused.
3. **PII stripping.** Never send student names, emails or registration numbers to any AI provider.
   Only academic content goes into prompts. (Tests in `tests/unit/privacy.test.js` check this.)
4. **RBAC at middleware level.** Every protected route: `protect` (JWT) → `authorize(...roles)` →
   controller. Ownership checks (e.g. "is this teacher the owner of this offering") use the shared
   helpers in `backend/utils/courseAccess.js` (`assertCourseAccess`, `assertCourseManager`).
   A student token must never reach a teacher/admin route.
5. **Secrets.** Never put keys in code or in committed files. All secrets live in
   `backend/.env` (gitignored). Never commit `.env`, `reference-data/`, `backend/uploads/`, or the
   survey `.xlsx` files in `docs/`.
6. **Answer keys stay hidden.** `Question.correctOptionIndex`, `Question.explanation`,
   `Question.modelAnswer`, `Assignment.modelAnswer` are `select: false`. Only select them
   explicitly (`.select("+field")`) for the owning teacher/admin or server-side grading.
7. **Response shape.** Every endpoint returns `{ success: true, data }` or
   `{ success: false, message }`.
8. Keep `npm audit` at 0 vulnerabilities in `frontend/` after adding packages.

---

## 3. Tech stack

| Layer | Tech |
|---|---|
| Backend | Node.js + Express 4 (MVC), Mongoose 8, `express-async-handler` on every controller |
| Database | MongoDB via Mongoose. Local: `mongodb://127.0.0.1:27017/novva-lms`; tests use `novva-lms-test` |
| Frontend | React 18 + Vite 6 + Tailwind CSS 3, React Router 7 |
| Auth | JWT (7-day expiry, header `Authorization: Bearer <token>`) + bcrypt (10 rounds) |
| AI | Provider failover chain in `backend/services/ai/`: Groq → NVIDIA → Gemini (OpenAI optional) |
| Embeddings | Gemini `gemini-embedding-001` (always Gemini, never part of failover) |
| Files | Local disk `backend/uploads/` (S3/Cloudinary deferred), served only via authenticated routes |
| PDF | `pdfkit` (fee challans, salary slips) |
| Email | Nodemailer over SMTP (Brevo), with skip rules (see §9) |
| Font | Google Sans, bundled via `@fontsource-variable/google-sans` (works offline) |
| Icons | Tabler Icons (`@tabler/icons-react`); never emoji in the UI |
| Tests | Jest + Supertest against a real local MongoDB (`novva-lms-test`) |

---

## 4. Running the project (Windows laptop)

Prerequisites: Node.js 20+, MongoDB Community running locally on port 27017.

```bash
# backend (terminal 1)
cd backend
npm install
npm start            # API on http://localhost:5000  (health: GET /api/health)
# or: npm run demo   # WIPES the local DB, reseeds demo data, then starts the server

# frontend (terminal 2)
cd frontend
npm install
npm run dev          # http://localhost:5173
```

- `npm run demo` reseeds everything (including `backend/uploads/`). It refuses non-local Mongo
  URIs. Ask the user before running it: it deletes their test data.
- Login rate limiters are in memory; restarting the backend clears any lockout.
- Tests: `cd backend && npm test` (all), `npm run test:unit`, `npm run test:integration`.
  `npm run test:live` makes real AI calls (needs keys). Frontend check: `cd frontend && npx vite build`.
- If a newly added file or export "doesn't exist" in the browser, it's Vite's stale cache:
  stop Vite, delete `frontend/node_modules/.vite`, restart.
- **Internet Download Manager (IDM)**, if running, intercepts PDF responses, so in-browser PDF
  downloads fail. Not a code bug; close IDM.

### Demo accounts (seeded by `npm run demo`; password for all: `Novva@2026`)

| Role | Email | Notes |
|---|---|---|
| Admin | admin@novva.demo | "System Admin" |
| Teacher | ayesha.khan@novva.demo | Dr. Ayesha Khan: Fall CS201, DB101; Spring CS101 |
| Teacher | sana.malik@novva.demo | Prof. Sana Malik: Fall CS310, SE301; Spring MATH101, ENG101 |
| Student | ali.raza@novva.demo | most demo data (quizzes, weak topics, grades, fees) |
| Students | bilal.ahmed, zara.sheikh, hira.fatima, usman.tariq, maryam.javed, hamza.iqbal, ayesha.noor `@novva.demo` | |
| Parent | parent.raza@novva.demo | Tariq Raza, linked to Ali Raza (father) |
| Registrar | registrar@novva.demo | Kamran Ali |
| HOD | hod.cs@novva.demo | Dr. Imran Shah, Computer Science dept |

Terms: Spring 2026 (past), Fall 2026 (current, `isActive`). Program: BS Software Engineering (BSSE).
`@novva.demo` is a fake domain on purpose: the app never sends mail to it.

---

## 5. Environment variables (`backend/.env`, gitignored; values already set on this machine)

Do not copy values anywhere. Read them from `backend/.env` when needed. `backend/.env.example`
documents every variable.

| Variable | Purpose |
|---|---|
| `PORT`, `NODE_ENV` | 5000, development |
| `MONGODB_URI` | local Mongo URI |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | auth tokens (7d) |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | only for `npm run seed:admin` |
| `CLIENT_URL` | CORS origin(s), comma-separated. Outside production, localhost and 127.0.0.1 on 5173/4173 are always allowed |
| `AI_PROVIDER_CHAIN` | `groq,nvidia,gemini` (tried left to right) |
| `AI_PROVIDER` | single-provider fallback if the chain is unset |
| `GROQ_API_KEY`, `GROQ_MODEL` | primary provider, `openai/gpt-oss-120b` |
| `NVIDIA_API_KEY`, `NVIDIA_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` | Gemini chat + embeddings |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | optional |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` | Brevo SMTP (`smtp-relay.brevo.com:587`, STARTTLS) |
| `EMAIL_DISABLED` | `true` = print emails to console instead of sending. Currently `false` (real email ON for the open house) |
| `EMAIL_SKIP_DOMAINS` | extra never-send domains (optional) |
| `AWS_*` | placeholders, S3 not used yet |
| Optional: `INSTITUTION_*` (PDF header), `RATE_LIMIT_DISABLED`, `AUTH_RATE_LIMIT_MAX`, `LOGIN_IP_RATE_LIMIT_MAX`, `AI_RATE_LIMIT_MAX`, `TRUST_PROXY` | |

Frontend: `VITE_API_URL` (optional, default `http://localhost:5000/api`).

---

## 6. Roles (6) and what each sees

| Role | Route | Sidebar nav (exact labels) |
|---|---|---|
| `admin` | `/admin` | Dashboard, Manage Users, Manage Courses, Departments, Programs, Parent Links, Fee Challans, Salary Slips, Account Settings |
| `teacher` | `/teacher` | Dashboard, My Courses, Calendar, Grade Approvals, Account Settings |
| `student` | `/student` | Dashboard, Register, My Courses, Calendar, My Results, Analytics, Attendance, Transcript, Degree Audit, Novva Assistant, Study Plan, Account Settings |
| `parent` | `/parent` | Dashboard, Attendance, Assignments, Fees, Upcoming, Novva Assistant, Account Settings |
| `registrar` | `/registrar` | Manage Courses (reuses `AdminCourses.jsx`), Account Settings |
| `hod` | `/hod` | Department Report, Account Settings |

- Teacher course detail tabs: Materials, Assignments, Quizzes, Attendance, Results, Grades, Announcements, Analytics.
- Student course detail tabs: Materials, Assignments, Quizzes, Announcements.
- `parent` sees only students linked via `ParentLink` (every parent endpoint checks the link first).
- `registrar`: terms, catalog, offerings, enrollment. Never users, fees or salaries.
- `hod`: read-only report for the one department in `User.department`.
- An `advisor` role existed once and was **removed completely**. Don't reintroduce it.
- Public routes: `/login`, `/forgot-password`, `/reset-password`, `/set-password`
  (forced first-login password change when `mustChangePassword` is true), `/quiz/:quizId`
  (full-screen quiz attempt, student only).

---

## 7. Data model (27 MongoDB collections, `backend/models/`)

`User, Course, Term, CourseOffering, Enrollment, Material, Quiz, Question, QuizAttempt, Answer,
ChatSession, Message, FeeChallan, FeeStructure, SalarySlip, ParentLink, ParentChatSession,
ParentMessage, Notification, AttendanceSession, AttendanceRecord, Assignment,
AssignmentSubmission, Grade, Department, Program, Announcement`

Key facts:
- **`Course` is a catalog entry** (title, code, description, creditHours, prerequisites,
  department). **`CourseOffering`** = course + term + teacher + sectionLabel + capacity +
  enrolledCount + weekly `schedule` array. Everything taught attaches to the offering:
  Enrollment, Material, Quiz, Assignment, AttendanceSession, ChatSession, Announcement all have a
  `courseOffering` field.
- `GET /api/courses` returns offerings **flattened** to look like a course (`_id` = offering id,
  `title`, `code`, `teacher`, `termName`, `isCurrentTerm`). Frontend "course id" = offering id.
- `User`: name, email (unique, lowercase), `passwordHash` (select:false, hidden in toJSON), role,
  isActive, `mustChangePassword`, optional `department` (hod) and `program` (student),
  password-reset token hash + expiry.
- Join collections, never embedded arrays: `Enrollment` (student+offering, unique),
  `ParentLink` (parent+student, unique, `relation`: father/mother/guardian/other),
  `QuizAttempt` (quiz+student, unique: one attempt per student per quiz),
  `AssignmentSubmission` (assignment+student, unique), `AttendanceRecord` (session+student, unique).
- `Question`: type `mcq|subjective`, options, `correctOptionIndex`*, `maxScore`, `topic`
  (drives weak-topic analytics), `explanation`*, `modelAnswer`*, `useRubricForGrading`
  (*select:false).
- `Answer`: `selectedOptionIndex` (always in ORIGINAL option order, even with shuffling),
  `textAnswer`, `gradeStatus`, `score`, `feedback`, `aiDraftScore`, `aiDraftJustification`.
- `Grade`: one per student+offering, teacher-finalized percentage → letter (4.0 scale in
  `utils/gradeScale.js`). Transcript, GPA and degree audit read only finalized grades.
- `Material` / `Assignment`: file fields, `textExtractionWarning`, `embeddings: [{chunkIndex, text, vector}]`.
- `Notification.type` enum: quiz_published, grade_posted, fee_challan_issued, salary_slip_issued,
  assignment_posted, assignment_graded, announcement_posted, deadline_changed. Add new types to the enum.

---

## 8. Backend map

```
backend/
  server.js                 Express app; helmet, CORS, routes, error middleware. Exports app for tests.
  config/db.js              Mongo connection;  config/institution.js (PDF header, env-driven)
  middleware/               authMiddleware (protect), rbacMiddleware (authorize),
                            rateLimitMiddleware, uploadMiddleware (multer), errorMiddleware
  controllers/              one per feature (see routes below)
  routes/                   one per resource, mounted in server.js
  services/ragEngine.js     text extraction (PDF/DOCX/PPTX/TXT), chunking, keyword + semantic selection,
                            classifyGenuineSources (citation accuracy)
  services/pdfEngine.js     fee challan + salary slip PDFs
  services/ai/              index.js (failover chain), groq/nvidia/gemini/openai providers,
                            openaiCompatStream.js (SSE parser), embeddings.js (Gemini only)
  utils/                    courseAccess (RBAC helpers), scoring (recomputeAttemptScore, resolveQuestion),
                            notify (notifyUsers), sendEmail, provisionAccount, quizShuffle, gradeScale,
                            scheduleConflict, termStatus, verifyFileSignature, checkExtractability,
                            formatAnalyticsSummary, generateToken
  scripts/seedDemo.js       full demo dataset (run via npm run demo);  scripts/seedAdmin.js
  tests/                    unit/, integration/, live/, helpers.js (makeUser, makeOffering, enroll, ...)
```

### API routes (all under `/api`)

| Mount | Endpoints (role) |
|---|---|
| `/auth` | POST login, POST forgot-password, POST reset-password (public, rate-limited); GET/PUT me; PUT me/password |
| `/users` | POST / (admin), POST /bulk CSV (admin), GET / (admin, registrar), PUT /:id (admin) |
| `/courses` | POST / catalog (admin, registrar); GET / (role-scoped list); GET /catalog; GET /:id; POST /:id/enroll/csv; GET /:id/enrollments; POST/GET /:id/materials; POST /:id/quizzes, POST /:id/quizzes/generate (AI); GET /:id/quizzes; GET /:id/question-bank; GET/POST/DELETE /:id/chat/messages (student, streaming NDJSON); POST /:id/study-plan (student, AI); POST/GET /:id/attendance; POST/GET /:id/assignments; GET /:id/grades, PUT /:id/grades/:studentId; GET /:id/analytics, GET /:id/gradebook.csv |
| `/materials` | GET /:id/download, PUT /:id/replace, DELETE /:id |
| `/quizzes` | GET /:id, PUT /:id/publish, PUT /:id/settings, POST /:id/attempts (student start/resume), GET /:id/attempts |
| `/attempts` | PUT /:id/answers (autosave), POST /:id/submit, GET /:id/review (student) |
| `/grading` | GET /pending, PUT /:id (admin, teacher: HITL approve) |
| `/assignments` | GET /:id/download, POST /:id/submit (student), GET /:id/submissions, GET /submissions/:id/download, PUT /submissions/:id (grade), PUT /:id (edit/extend deadline) |
| `/attendance` | GET/PUT /sessions/:sessionId |
| `/fee-challans` | POST/GET /structures, POST /generate (from registration), POST /, GET / (scoped), PUT /:id/status, GET /:id/pdf (admin, owner, linked parent) |
| `/salary-slips` | POST /, GET / (scoped), GET /:id/pdf |
| `/analytics` | GET /me (student, optional ?courseId=) |
| `/parent-links` | GET /my-children; GET /:studentId/analytics, /attendance, /assignments, /fees, /upcoming; GET/POST /:studentId/chat/messages (parent); POST / , GET / , DELETE /:id (admin) |
| `/notifications` | GET /, PUT /read-all, PUT /:id/read |
| `/terms` | POST / (admin, registrar), GET / |
| `/offerings` | POST / (admin, registrar; checks teacher schedule conflicts) |
| `/registration` | GET /offerings, POST /offerings/:id, DELETE /offerings/:id (student; window, prerequisites, atomic seat, schedule conflict) |
| `/transcript` | GET /me (student) |
| `/degree-audit` | GET /me (student) |
| `/departments` | POST /, GET /, GET /:id/report (admin, own-dept hod) |
| `/programs` | POST /, GET / (admin) |
| `/calendar` | GET /upcoming?days= (student, teacher) |
| `/` (announcements) | GET/POST /courses/:id/announcements, DELETE /announcements/:id |

### AI layer details
- Every AI call goes through `getAIProvider()` in `services/ai/index.js`; controllers never call a
  provider directly. Methods: `generateQuiz`, `chat`/`chatStream`, `parentChat`/`parentChatStream`,
  `gradeSubjective`, `generateStudyPlan`. Failover moves to the next provider on any error;
  for streams, only before the first token.
- System prompts (`CHAT_SYSTEM_PROMPT`, `PARENT_CHAT_SYSTEM_PROMPT`, study-plan prompt) are kept
  **byte-identical across all providers**. If you change one, change all of them (a unit test checks).
- Chat endpoints stream `application/x-ndjson` lines: `{type: "start"|"delta"|"done"|"error"}`.
  Validation errors happen before streaming starts (normal HTTP errors).
- Embeddings are computed in the background after upload; without them retrieval falls back to
  keyword overlap. AI grading drafts also run in the background after the response is sent.
- `aiLimiter` (per user) protects chat, parent chat, quiz generation and study plan.

---

## 9. Email rules
- `utils/sendEmail.js`: if SMTP isn't configured or `EMAIL_DISABLED=true`, emails are printed to
  the console. Addresses on `novva.demo`, `example.com/org/net`, `test.local` and any domain in
  `EMAIL_SKIP_DOMAINS` are **never sent**, only logged.
- `utils/notify.js#notifyUsers` creates in-app notifications (awaited) and sends email
  fire-and-forget (never blocks the request).
- Admin-created accounts get a temp password by email and `mustChangePassword: true`
  (`utils/provisionAccount.js`).

---

## 10. Frontend map

```
frontend/src/
  main.jsx            imports Google Sans + index.css
  App.jsx             routes (see §6), RootRedirect by role
  context/AuthContext.jsx   token/role/name/mustChangePassword in localStorage (novva_* keys)
  api/                one module per resource; axios.js adds the JWT, 401 → logout, 429 never logs out.
                      Streaming chat uses raw fetch (api/chat.js, api/parentChat.js).
                      File downloads use authenticated blob downloads (JWT is a header, so <a href> can't work).
  components/ui/      shared primitives: Badge, Button, Card (variants), StatCard, CourseCard, Tabs,
                      IconButton, EmptyState, LoadingState, SearchInput, NovvaLogo. Always reuse these.
  components/         DashboardShell (sidebar + header + NotificationBell; NAV_ICONS map),
                      ProtectedRoute, TermGroupedCourseGrid, CourseAnnouncements, DeadlineEditor,
                      TeacherCourseAnalytics, BulkUserImport, DegreeAuditView,
                      parent/ParentChildViews.jsx, quiz/ (QuestionBankPicker, QuizSettingsFields/Modal)
  pages/              one page per nav item (*Dashboard.jsx files switch on activeNav)
```

Adding a nav item: add the label to the dashboard's `NAV_ITEMS`, render it in that dashboard's
switch, and add an icon for the label in `DashboardShell.jsx`'s `NAV_ICONS`.

### Design system (`frontend/tailwind.config.js`; reuse tokens, never hardcode new colors)

| Token | Value |
|---|---|
| `navy` (primary) | `#1F3864` |
| `navy-light` (blue) | `#2E75B6` |
| `bg-page` | `#F4F6F9` |
| `text-main` / `text-muted` | `#1a2332` / `#64748b` |
| `line` (borders) | `#e2e8f0` |
| `success` | `#1E8449` |
| badges | blue `#E6F1FB/#0C447C`, amber `#FAEEDA/#633806`, green `#EAF3DE/#27500A`, red `#fdf0f0/#A32D2D` |
| radius | `rounded-card` 8px, `rounded-input` 4px |
| shadow | `shadow-card`, `shadow-card-hover` |
| font | Google Sans (weights 400 to 700) |

Conventions: card titles `text-[13px] font-bold text-navy`; use `Card variant=...` for colored
cards (don't override bg/border via className); Tailwind classes must be literal strings (no
`text-[${x}]`); sidebar is 200px navy; mobile: sidebar becomes a drawer below `lg`; every list
that grows gets a `SearchInput` client-side filter. Logo is the "Edge Cut" tilted N
(`components/ui/NovvaLogo.jsx`, `public/favicon.svg`).

---

## 11. Coding conventions
- New backend feature: Model → Controller (wrapped in `asyncHandler`) → Route with `protect` +
  `authorize`, mounted in `server.js`. Throw errors after `res.status(code)`; `errorMiddleware.js`
  formats them (also handles Mongoose duplicate keys, validation and cast errors, Multer errors).
- Reuse shared helpers instead of duplicating logic: `computeAnalyticsForStudent`,
  `computeTranscriptForStudent`, `computeDegreeAudit`, `computeUpcoming`,
  `recomputeAttemptScore`/`resolveQuestion`, `notifyUsers`, `provisionUser`.
- Uploads: allowed types PDF, PPTX, DOCX, TXT, JPG, PNG, ZIP (20 MB). Real file signatures are
  verified (`utils/verifyFileSignature.js`). Files are never served from a static folder.
- Add or update tests in `backend/tests/integration` for every new endpoint, including RBAC (403s).
- After every change: run the relevant tests and `npx vite build`, check the page in the browser.
- Commit messages: imperative summary line, short body. Don't commit `.env`, uploads, `reference-data/`.
- Document notable changes as a new entry at the end of the "Current Status" section of `CLAUDE.md`.
- Communicate with the user in Roman Urdu (Urdu in Latin letters) unless they write in English.

---

## 12. Docs and other folders
- `docs/`: FYP Phase 2/3 SDS documents (`.docx`, edited by the team, don't regenerate them),
  open-house posters (`Novva-LMS-Open-House-Poster-v1/v2/v3.*`; v3 is final), `docs/icons/`
  (logo concepts, UCP logo files), `docs/phase3-diagrams/`, survey responses (`.xlsx`, never commit).
- `design-system/`: the 7 original HTML prototypes the UI was built from.
- `SETUP_GUIDE.txt`: step-by-step setup guide for a new teammate.
- `render.yaml`: Render deployment config (production deploy not active; demo runs locally).
- `reference-data/`: private reference material, never commit.
