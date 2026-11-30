# TalentFlow — AI Recruiter (Next.js)

Next.js 15 migration of the TalentFlow AI Recruitment platform with App Router, TypeScript, and Tailwind CSS.

## Features

- **Demo Authentication**: Switch seamlessly between **HR Portal** and **Technical Interviewer** roles.
- **HR Portal**:
  - Overview Dashboard with Recharts interactive charts (application trends & hiring funnel) and live metrics.
  - Jobs Management (Active, Draft, Closed, Archive, Duplicate, Create role with multi-stage workflow designer).
  - Job Details with Applicants pipeline, vacancy info, and workflow overview.
  - Candidate Directory with AI match scores, filter by job/stage, and manual/resume profile addition.
  - Interactive Recruitment Pipeline (drag & drop between stages).
  - AI Resume Screening dashboard with simulated AI ranking and one-click shortlisting/rejection.
  - Question Bank with category filters, difficulty tags, and custom question creation.
  - Assessments & Coding Challenges with live code pad and simulated test-runner.
  - Interview Calendar with week-by-week grid, conflict detection, and scheduling dialog.
  - Interviewer Workload Management, Feedback Scorecards, Final Decision Committee, and Offer Tracking.
  - Reports & Analytics with CSV export.
  - Real-time Notifications & Audit logs.
- **Interviewer Workspace**:
  - Dedicated Interviewer Dashboard with today's interview countdown and pending scorecards.
  - Interactive Live Technical Workspace with candidate summary, coding editor, challenge selector, test runner, and structured 4-criteria evaluation scorecard (Problem solving, Code quality, System design, Communication).
  - My Availability weekly scheduler.
  - Interviewer Profile & performance statistics.

## Getting Started

1. Install dependencies:
```bash
npm install
# or
pnpm install
```

2. Run development server:
```bash
npm run dev
# or
pnpm dev
```

3. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Production backend (in progress)

TalentFlow is moving from browser mock data to PostgreSQL one module at a time. See `docs/MIGRATION_PLAN.md`.

**Already on the database:** authentication and roles (Auth.js), jobs, candidates, applications and stage history, AI resume extraction and assessment generation (OpenAI: `OPENAI_API_KEY` and `OPENAI_MODEL`), rule-based resume screening, private storage of the original resume on Neon Object Storage with short-lived signed downloads (see `docs/STORAGE.md`), plus the audit log of those actions. **Still in the browser store:** assessments, the portal, interviews, feedback, offers and notifications. Their stage changes sync to the server through a validated bridge (see the plan).

### Setup

```bash
pnpm install                  # also runs `prisma generate`
cp .env.example .env          # run `neon env pull` for DATABASE_URL, DATABASE_URL_UNPOOLED and AWS_* storage vars; then fill in AUTH_SECRET, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
cp .env .env.local            # Next.js reads .env.local
pnpm db:migrate               # apply migrations (prisma migrate deploy)
pnpm db:seed                  # WIPES the schema, then creates the admin account + coding-challenge library (no sample data)
pnpm dev
```

Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. The admin account opens the HR portal; jobs, candidates and assessments start empty.

### Tests

Integration and E2E tests use an **isolated schema** (`e2e`) so they never touch your working data. Create `.env.e2e.local` (gitignored) with the same values as `.env`, but add `&schema=e2e` to `DATABASE_URL` and `DATABASE_URL_UNPOOLED`. Then:

```bash
pnpm test                                   # unit tests (no DB)
set -a; . ./.env.e2e.local; set +a           # bash: load the test env into this shell
pnpm db:migrate && pnpm exec tsx prisma/seed.ts   # create + seed the e2e schema (prints the schema it wipes)
pnpm test:integration                       # services against PostgreSQL (refuses unless schema=e2e)
# E2E: separate build folder so it doesn't clash with `next dev`; server started from the test env shell
NEXT_DIST_DIR=.next-e2e pnpm build && NEXT_DIST_DIR=.next-e2e pnpm start -p 3132
E2E_BASE_URL=http://localhost:3132 pnpm test:e2e
```

Never point tests at production. Check which schema the seed reports before it runs.

### Security already in place

- bcrypt (cost 12) password hashes.
- 8-hour JWT sessions in signed HttpOnly cookies.
- Accounts lock for 15 minutes after 5 failed attempts.
- Failed sign-ins are rate-limited per IP and per email, with the counters held in Postgres.
- Middleware gates every page and API, and each route handler checks the role again.
- Zod validation on every write, plus database CHECK and foreign-key constraints.
- Postgres exclusion constraints prevent double-booked interviews.
- Invitation tokens are stored only as hashes.
- Structured JSON logs; 500 errors return only an opaque reference ID.
- Security headers are set, and `/api/health` serves as a readiness probe.

## Mock workflow (demo mode)

Everything runs in the browser against a **mock store** (`lib/mock/`). Nothing is sent to a backend.

- **Store**: `lib/mock/store.ts` keeps the data in `localStorage` (`tf-mock-db`) and syncs it across tabs. Use **Reset demo data** in the sidebar to restore the seed (`lib/mock/seed.ts`).
- **Rules** (`lib/mock/logic.ts`):
  - Screening: ≥ 70% moves the candidate to Assessment; below 70% is rejected.
  - Assessments: 40 questions are generated from the job (simulated AI). The pass mark is 70%.
  - Skill confidence: a score below 80% raises a flag only. It never auto-rejects.
  - Interviewer recommendation: scored on skills, domain, experience and availability.
  - Scheduling: checks for conflicts before booking.
- **Demo clock**: "today" is fixed at `2026-10-30` (`DEMO_TODAY`).
- **Candidate portal**: `/candidate/assessment/<token>`. HR copies the link from the candidate profile after sending an invite. Demo tokens: `demo-aarav-react` (pending) and `demo-expired-lavanya` (expired).
- **Simulated features**:
  - AI resume extraction and scoring.
  - Coding evaluation: a keyword/structure heuristic. Code is never executed.
  - Meeting links: `*.mock.talentflow.demo`. No Google Meet, Zoom or Teams API is called.
  - Emails and notifications: in-app only.
- **Real backend**: replace the action objects in `lib/mock/store.ts` (`jobActions`, `candidateActions`, `applicationActions`, `assessmentActions`, `portalActions`, `interviewActions`, `feedbackActions`, `offerActions`) with API calls. The pages only call those actions and the `useDb()` / `sel` selectors.
