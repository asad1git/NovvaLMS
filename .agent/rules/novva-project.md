---
trigger: always_on
---

# Novva LMS workspace rules

Before any task in this repository:
1. Read `AGENTS.md` (full project context: stack, roles, data model, API map, frontend map,
   design system, conventions, non-negotiable rules).
2. Read `docs/DEVELOPMENT_CONTINUATION.md` (current state, recent changes, open items, gotchas).
3. For the detailed history behind a feature, search `CLAUDE.md` by feature name.

Always:
- Keep HITL grading, RAG-only answers, PII stripping and middleware RBAC exactly as described in
  `AGENTS.md` section 2.
- Never copy secrets out of `backend/.env`, and never commit `.env`, `backend/uploads/`,
  `reference-data/` or the survey `.xlsx` files in `docs/`.
- Ask before running `npm run demo` (it wipes the local database).
- Work on branch `feature/phase3-testing`; run the affected tests and `npx vite build` after changes.
- Reply to the user in Roman Urdu unless they write in English.
