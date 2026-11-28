/* Development / staging seed.
 * Loads the same sample data the UI was designed around (lib/mock/seed.ts) into PostgreSQL so
 * every existing screen has realistic content. Re-running is safe: it wipes and reloads.
 *
 *   SEED_DEFAULT_PASSWORD=...  pnpm db:seed
 *
 * Staff passwords are bcrypt-hashed. If SEED_DEFAULT_PASSWORD is not set a random password is
 * generated and printed once to this terminal. Never run against production
 * (blocked unless SEED_ALLOW_PRODUCTION=1).
 */
import { PrismaClient, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { buildSeed, type SeedInvitation } from "../lib/mock/seed";
import { DEFAULT_TZ, zonedToUtc } from "../lib/server/time";
import { hashToken } from "../lib/server/tokens";
import { dbSchema, qualified } from "../lib/server/db-schema";
import { normalizeLinkedin, normalizePhone } from "../lib/validation/candidate";

const prisma = new PrismaClient();

/** "2026-10-30 09:10" or "2026-10-30" (IST wall clock in the sample data) → Date */
const ts = (s?: string | null): Date | null => {
  if (!s) return null;
  const [d, t] = s.split(" ");
  return zonedToUtc(d, (t ?? "09:00").slice(0, 5), DEFAULT_TZ);
};
const num = (id: string) => Number(id.replace(/^\D+-?/, "")) || 0;

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.SEED_ALLOW_PRODUCTION !== "1") {
    throw new Error("Refusing to seed a production database (set SEED_ALLOW_PRODUCTION=1 to override).");
  }
  const schema = dbSchema();
  console.log(`Seeding schema "${schema}" (all its rows will be replaced)…`);
  const s = buildSeed();
  let password = process.env.SEED_DEFAULT_PASSWORD;
  if (!password) {
    password = randomBytes(9).toString("base64url");
    console.log(`\n  No SEED_DEFAULT_PASSWORD set — generated staff password: ${password}\n`);
  }
  if (password.length < 10) throw new Error("SEED_DEFAULT_PASSWORD must be at least 10 characters.");
  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.$transaction(
    async (tx) => {
      // wipe (children first)
      for (const t of ["AuditLog", "Notification", "EmailOutbox", "Offer", "Feedback", "Interview", "AssessmentResult", "Invitation", "AssessmentChallenge", "AssessmentQuestion", "Question", "Assessment", "Challenge", "StageEvent", "Application", "CandidateNote", "Candidate", "Job", "User", "Interviewer", "RateLimit"]) {
        await tx.$executeRawUnsafe(`DELETE FROM ${qualified(t)}`);
      }

      await tx.interviewer.createMany({ data: s.interviewers.map(({ ...iv }) => ({ ...iv, timezone: DEFAULT_TZ })) });
      await tx.user.createMany({
        data: s.users.map((u) => ({ id: u.id, email: u.email.toLowerCase(), name: u.name, title: u.title, role: u.role, passwordHash, interviewerId: u.interviewerId ?? null })),
      });
      const hr = await tx.user.findFirstOrThrow({ where: { role: "hr" } });

      await tx.job.createMany({
        data: s.jobs.map((j) => ({
          id: j.id, title: j.title, department: j.department, location: j.location, minExp: j.minExp, maxExp: j.maxExp, vacancies: j.vacancies, status: j.status,
          type: j.type, salary: j.salary, summary: j.summary, responsibilities: j.responsibilities, education: j.education, skills: j.skills, optionalSkills: j.optionalSkills,
          assessmentCategories: j.assessmentCategories, workflow: j.workflow as unknown as Prisma.InputJsonValue, createdAt: ts(j.createdAt)!, createdById: hr.id,
        })),
      });
      await tx.candidate.createMany({
        data: s.candidates.map((c) => ({
          id: c.id, name: c.name, email: c.email.toLowerCase(), phone: c.phone, phoneNorm: normalizePhone(c.phone), location: c.location, designation: c.designation,
          experience: c.experience, skills: c.skills, source: c.source, verifiedByHr: c.verifiedByHr, linkedin: c.linkedin ?? null, linkedinNorm: normalizeLinkedin(c.linkedin),
          resume: c.resume as unknown as Prisma.InputJsonValue, addedAt: ts(c.addedAt)!,
        })),
      });
      const notes = s.candidates.flatMap((c) => c.notes.map((n) => ({ candidateId: c.id, text: n.text, byName: n.by, at: ts(n.at)! })));
      if (notes.length) await tx.candidateNote.createMany({ data: notes });

      await tx.application.createMany({
        data: s.applications.map((a) => ({
          id: a.id, candidateId: a.candidateId, jobId: a.jobId, appliedAt: ts(a.appliedAt)!, stage: a.stage, status: a.status, match: a.match,
          screening: a.screening ? (a.screening as unknown as Prisma.InputJsonValue) : Prisma.DbNull, rejectionReason: a.rejectionReason ?? null,
          hrEvaluation: a.hrEvaluation ? (a.hrEvaluation as unknown as Prisma.InputJsonValue) : Prisma.DbNull, decision: a.decision ? (a.decision as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        })),
      });
      await tx.stageEvent.createMany({ data: s.applications.flatMap((a) => a.history.map((h) => ({ applicationId: a.id, at: ts(h.at)!, stage: h.stage, note: h.note, actor: h.actor }))) });

      await tx.challenge.createMany({
        data: s.challenges.map((c) => ({ id: c.id, title: c.title, difficulty: c.difficulty, languages: c.languages, timeLimit: c.timeLimit, tags: c.tags, skills: c.skills, description: c.description, starter: c.starter, signals: c.signals, tests: c.tests })),
      });
      // assessments before generated questions (FK)
      await tx.assessment.createMany({
        data: s.assessments.map((a) => ({ id: a.id, name: a.name, jobId: a.jobId, categories: a.categories, questionCount: a.questionCount, duration: a.duration, passScore: a.passScore, status: a.status, generatedBy: "Sample data", createdAt: ts(a.createdAt)! })),
      });
      await tx.question.createMany({
        data: s.questions.map((q) => ({ id: q.id, text: q.text, category: q.category, type: q.type, difficulty: q.difficulty, options: q.options ?? [], answer: q.answer ?? null, skill: q.skill ?? null, source: q.source, assessmentId: q.assessmentId ?? null })),
      });
      await tx.assessmentQuestion.createMany({ data: s.assessments.flatMap((a) => a.questionIds.map((questionId, position) => ({ assessmentId: a.id, questionId, position }))) });
      await tx.assessmentChallenge.createMany({ data: s.assessments.flatMap((a) => a.challengeIds.map((challengeId, position) => ({ assessmentId: a.id, challengeId, position }))) });

      for (const inv of s.invitations as SeedInvitation[]) {
        const asm = s.assessments.find((a) => a.id === inv.assessmentId);
        const started = ts(inv.startedAt);
        const created = await tx.invitation.create({
          data: {
            id: inv.id, tokenHash: hashToken(inv.seedToken), tokenHint: inv.tokenHint, durationMin: inv.durationMin, applicationId: inv.applicationId, assessmentId: inv.assessmentId, status: inv.status,
            sentAt: ts(inv.sentAt)!, expiresAt: ts(inv.expiresAt)!, startedAt: started, deadlineAt: started && asm ? new Date(started.getTime() + asm.duration * 60000) : null,
            submittedAt: ts(inv.submittedAt),
          },
        });
        const r = s.results.find((x) => x.invitationId === inv.id);
        if (r) {
          await tx.assessmentResult.create({
            data: {
              id: r.id, invitationId: created.id, applicationId: r.applicationId, assessmentId: r.assessmentId, answers: r.answers, code: r.code, codingTests: r.codingTests,
              sections: r.sections as unknown as Prisma.InputJsonValue, objectiveScore: r.objectiveScore, codingScore: r.codingScore, overall: r.overall, passed: r.passed,
              passScore: r.passScore, skillScores: r.skillScores, submittedAt: ts(r.submittedAt)!, timeTakenMin: r.timeTakenMin, seeded: true,
            },
          });
        }
      }

      for (const i of s.interviews) {
        const startsAt = zonedToUtc(i.date, i.time, DEFAULT_TZ);
        await tx.interview.create({
          data: {
            id: i.id, applicationId: i.applicationId, ...(i.kind === "HR" ? { hostUserId: i.interviewerId } : { interviewerId: i.interviewerId }), kind: i.kind, round: i.round, startsAt, endsAt: new Date(startsAt.getTime() + i.duration * 60000),
            timezone: DEFAULT_TZ, duration: i.duration, mode: i.mode, provider: i.provider, meetingLink: null, meetingSource: "none", status: i.status, feedback: i.feedback,
            recommendationScore: i.recommendationScore ?? null, rescheduledFrom: i.rescheduledFrom ?? null, cancelReason: i.cancelReason ?? null, createdAt: ts(i.createdAt) ?? undefined,
          },
        });
      }
      await tx.feedback.createMany({
        data: s.feedbacks.map((f) => ({
          id: f.id, interviewId: f.interviewId, applicationId: f.applicationId, interviewerId: f.interviewerId, round: f.round, ratings: f.ratings, overall: f.overall,
          recommendation: f.recommendation, strengths: f.strengths, weaknesses: f.weaknesses, notes: f.notes, submittedAt: ts(f.submittedAt)!, updatedAt: ts(f.updatedAt),
        })),
      });
      await tx.offer.createMany({ data: s.offers.map((o) => ({ id: o.id, applicationId: o.applicationId, jobId: o.jobId, ctc: o.ctc, joining: o.joining, status: o.status, sentAt: ts(o.sentAt) })) });
      await tx.notification.createMany({ data: s.notifications.map((n) => ({ id: n.id, audience: n.audience, kind: n.kind, title: n.title, body: n.body, type: n.type, link: n.link ?? null, read: n.read, at: ts(n.at)! })) });
      await tx.auditLog.createMany({ data: s.activity.map((a) => ({ id: a.id, at: ts(a.at)!, actor: a.actor, action: a.action, target: a.target, candidateId: a.candidateId ?? null, applicationId: a.applicationId ?? null, ip: a.ip ?? null })) });

      // move sequences past seeded IDs
      const seqs: [string, string, string][] = [
        ["job_id_seq", "Job", "J-"], ["candidate_id_seq", "Candidate", "C-"], ["application_id_seq", "Application", "APP-"], ["question_id_seq", "Question", "Q-"],
        ["challenge_id_seq", "Challenge", "CH-"], ["assessment_id_seq", "Assessment", "A-"], ["result_id_seq", "AssessmentResult", "R-"], ["interviewer_id_seq", "Interviewer", "IV-"],
        ["interview_id_seq", "Interview", "I-"], ["feedback_id_seq", "Feedback", "F-"], ["offer_id_seq", "Offer", "O-"], ["notification_id_seq", "Notification", "N-"], ["audit_id_seq", "AuditLog", "L-"],
      ];
      for (const [seq, table, prefix] of seqs) {
        const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM ${qualified(table)} WHERE id LIKE '${prefix}%'`);
        const max = rows.reduce((m, r) => Math.max(m, num(r.id)), 0);
        await tx.$executeRawUnsafe(`SELECT setval('${qualified(seq)}', ${Math.max(max, 1)}, ${max > 0})`);
      }
    },
    { timeout: 120_000, maxWait: 20_000 },
  );

  const counts = await Promise.all([prisma.job.count(), prisma.candidate.count(), prisma.application.count(), prisma.interview.count(), prisma.user.count()]);
  console.log(`Seeded jobs=${counts[0]} candidates=${counts[1]} applications=${counts[2]} interviews=${counts[3]} users=${counts[4]}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
