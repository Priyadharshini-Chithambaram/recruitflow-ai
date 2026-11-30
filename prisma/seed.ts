/* Database reset + seed.
 * WIPES every table in the target schema, then creates only:
 *   - one administrator account from SEED_ADMIN_EMAIL (or SEED_ADMIN_Email) and SEED_ADMIN_PASSWORD
 *   - the coding-challenge library (reference content the "Coding" assessment category draws from)
 * No sample jobs, candidates, applications, assessments, interviews or other dummy records are created.
 *
 *   pnpm db:seed
 *
 * Never run against production (blocked unless SEED_ALLOW_PRODUCTION=1).
 */
import { PrismaClient, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { challengeSeed } from "../lib/mock/question-bank";
import { dbSchema, qualified } from "../lib/server/db-schema";

const prisma = new PrismaClient();

// children first, so foreign keys never block the delete
const TABLES = [
  "AuditLog", "Notification", "EmailOutbox", "Offer", "Feedback", "Interview", "AssessmentAttempt", "AssessmentResult", "Invitation",
  "AssessmentChallenge", "AssessmentQuestion", "Question", "Assessment", "Challenge", "StageEvent", "Application", "CandidateNote",
  "Candidate", "Job", "User", "Interviewer", "RateLimit",
];
const SEQUENCES = [
  "job_id_seq", "candidate_id_seq", "application_id_seq", "question_id_seq", "challenge_id_seq", "assessment_id_seq", "result_id_seq",
  "interviewer_id_seq", "interview_id_seq", "feedback_id_seq", "offer_id_seq", "notification_id_seq", "audit_id_seq",
];

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.SEED_ALLOW_PRODUCTION !== "1") {
    throw new Error("Refusing to seed a production database (set SEED_ALLOW_PRODUCTION=1 to override).");
  }
  const email = (process.env.SEED_ADMIN_EMAIL ?? process.env.SEED_ADMIN_Email ?? "").trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set SEED_ADMIN_EMAIL (or SEED_ADMIN_Email) to the administrator's email address.");
  if (password.length < 10) throw new Error("SEED_ADMIN_PASSWORD must be at least 10 characters.");

  const schema = dbSchema();
  console.log(`Resetting schema "${schema}" — every row will be deleted…`);
  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.$transaction(
    async (tx) => {
      for (const t of TABLES) await tx.$executeRawUnsafe(`DELETE FROM ${qualified(t)}`);
      // restart business-ID sequences so the first job is J-1, the first candidate C-1, …
      for (const seq of SEQUENCES) await tx.$executeRawUnsafe(`SELECT setval('${qualified(seq)}', 1, false)`);

      await tx.user.create({ data: { email, name: "Administrator", title: "Administrator", role: "admin", passwordHash } });

      await tx.challenge.createMany({
        data: challengeSeed.map((c) => ({
          title: c.title, difficulty: c.difficulty, languages: c.languages, timeLimit: c.timeLimit, tags: c.tags, skills: c.skills,
          description: c.description, starter: c.starter, signals: c.signals, tests: c.tests as unknown as Prisma.InputJsonValue,
        })),
      });
    },
    { timeout: 60_000, maxWait: 20_000 },
  );

  const [users, challenges, jobs, candidates] = await Promise.all([prisma.user.count(), prisma.challenge.count(), prisma.job.count(), prisma.candidate.count()]);
  console.log(`Done. users=${users} (admin: ${email}) challenges=${challenges} jobs=${jobs} candidates=${candidates}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
