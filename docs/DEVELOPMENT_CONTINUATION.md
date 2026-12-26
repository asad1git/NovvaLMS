# Novva LMS: Development Continuation

Handoff notes for continuing development (written 26 Dec 2026). Read `AGENTS.md` first for the
full project context; this file covers where the work stands, what's open, and how to pick it up.

---

## 1. Where things stand

- The original 11-story, 47-point backlog (Sprints 1 to 9) is **complete**.
- On top of it, a large post-backlog phase is also complete: university features (terms and
  offerings, GPA/transcripts, self-registration, scheduling conflicts, fee automation, registrar and
  HOD roles, programs and degree audit), assignments, attendance, notifications, announcements,
  calendar, AI quality work (streaming, embeddings, citations, rubric grading, study plan and
  flashcards), quiz integrity (availability windows, shuffling, question bank), teacher class
  analytics with gradebook CSV, bulk user import, security hardening (rate limits, helmet, forced
  password change), mobile responsiveness and accessibility.
- **Next milestone: FoIT Open House, 2 Jan 2027.** The project is demoed locally on one laptop.
  Poster submission deadline: 29 Dec 2026, 4 PM (24x60 in standee, advisor signature on the back,
  with stand, to Dr. Taimoor Hassan, office F304; get a receipt). Final poster:
  `docs/Novva-LMS-Open-House-Poster-v3.pdf`.
- **Git:** branch `feature/phase3-testing`, pushed to `origin`. Last commits:
  - `be45344` Switch the app font from Inter to Google Sans
  - `a682357` Parent portal: rename 'AI Assistant' to 'Novva Assistant'
  - `ceb09c1` / `a85f6dd` Remove the advisor role entirely
  - `40b2efe` Parent portal: attendance, assignments, fees, upcoming; redesigned Parent Links
  - `21e4121` Login: CORS for 127.0.0.1; clear message when the server is unreachable
  - `1f3cb82` Demo accounts on @novva.demo; never send mail to demo/test domains
- Last full test run: 241/241 passing (before the most recent small changes; the targeted suites
  for every change since then pass).

## 2. Recent changes (newest first)

1. **Font**: Google Sans replaces Inter app-wide (bundled, works offline).
2. **Parent portal**: new Attendance, Assignments, Fees (with challan PDF download) and Upcoming
   pages (`components/parent/ParentChildViews.jsx`, `controllers/parentChildController.js`);
   chatbot renamed to "Novva Assistant". `ParentLink.relation` added.
3. **Admin Parent Links page rebuilt**: stat cards, type-to-search pickers, relation, parents
   grouped as cards, confirm-before-unlink, list search, "students without a parent" chips.
4. **Advisor role removed** completely (model, routes, pages, seed, tests).
5. **CORS**: localhost and 127.0.0.1 both allowed in dev; login shows "Can't reach the Novva
   server" instead of blaming the password when the backend is down.
6. **Email**: demo accounts moved to `@novva.demo`; that domain and test domains are never mailed.
   Real email is currently ON (`EMAIL_DISABLED=false`) so visitors who create accounts with real
   addresses receive credentials.
7. **Teachers can change/extend assignment deadlines** (`PUT /api/assignments/:id`,
   `components/DeadlineEditor.jsx`); students get a `deadline_changed` notification and late flags
   are recomputed.
8. **Login page**: navy left half filled by the large tilted "N" logo; form on the right.
9. Smaller fixes: chat input keeps focus after sending; topic-bar % labels no longer overflow;
   "Generate with AI" opens and scrolls to the quiz form with the drafted questions.

## 3. Uncommitted work in the tree (belongs to the user, don't commit it without asking)
- `frontend/src/pages/Login.jsx`: the user removed the 👋 emoji from "Welcome back".
- `docs/` files: SDS `.docx` edits, posters, icons, survey `.xlsx` (never commit the `.xlsx`).
- `reference-data/`: private, never commit.

## 4. Open items / ideas (not started; ask the user before doing any)

Open house polish:
- Quiz attempt options aren't keyboard-selectable (mouse only). Small accessibility fix.
- Poster v1 still says "235 automated tests" (now 241+). Only matters if v1 is printed.
- Optional: a high-resolution official UCP logo for the poster (current one is 426 px).

Launch readiness (P0, before real university use):
- Move file storage from local disk to S3/Cloudinary (`Material.fileUrl` is already named for it).
- Token revocation (no logout-everywhere / tokenVersion yet); the forced-password gate is
  frontend-only.
- CI pipeline and merging `feature/phase3-testing` into `main`.
- Backend `npm audit` has 4 findings that need a Mongoose 9 major upgrade (deferred).

Features (P1/P2):
- Edit/delete for quizzes and assignments after creation; grade weighting per course.
- OCR for image-only PDFs and photographed answers.
- Server-side pagination for very large lists.
- Measure the "60% less workload" claim with a small teacher pilot.
- Out of scope by user decision: parent privacy switch, parent email alerts, teacher-parent messaging.

## 5. How to continue safely

1. Start Mongo, then `cd backend && npm start` and `cd frontend && npm run dev`.
   Use `npm run demo` only with the user's OK (it wipes the local database and uploads).
2. Before editing a feature, read its controller, route, frontend page and its integration test.
   Search `CLAUDE.md` for the feature name to understand past decisions.
3. Keep the non-negotiables from `AGENTS.md` §2 (HITL, RAG, PII, RBAC, secrets).
4. After a change: run the affected tests (`npx jest --runInBand tests/integration/<file>`),
   `cd frontend && npx vite build`, and check the page in the browser with the right demo role.
5. Commit on `feature/phase3-testing` with a clear message, push, and add a short entry at the end
   of `CLAUDE.md`'s "Current Status" section.

## 6. Known gotchas
- Vite stale cache after adding a new file or export: stop Vite, delete
  `frontend/node_modules/.vite`, restart.
- IDM (Internet Download Manager) breaks in-browser PDF downloads while it runs.
- 10 wrong passwords lock that one account for 15 minutes; restarting the backend clears it.
- Real SMTP is on: creating a user with a real address sends a real email (Brevo free quota is
  about 300/day). `@novva.demo` and `example.com` are never mailed.
- Changing an AI system prompt means changing it identically in every provider file.
- Gemini models get retired; if a model 404s, change `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL`
  in `.env`, not the code.
- Mongoose schema defaults don't backfill existing documents; use an `updateMany` when adding a
  required field.
- Low RAM on this laptop once killed the dev servers; close heavy apps if things stop responding.
