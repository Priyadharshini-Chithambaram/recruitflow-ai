import "server-only";
import { knownDepartment } from "@/lib/departments";
import { canonicalExpertise } from "./interviewer-catalogue";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import type { Interviewer as InterviewerDTO, InterviewerAccountStatus } from "@/lib/mock/types";
import { ACTIVATION_TTL_HOURS, type ActivateDTO, type InterviewerCreateDTO, type InterviewerUpdateDTO, type interviewerListQuerySchema, type myInterviewerSchema } from "@/lib/validation/interviewer";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { log } from "../logger";
import { rateLimit } from "../rate-limit";
import type { SessionUser } from "../session";
import { hashToken, newActivationToken } from "../tokens";
import { activationEmail } from "../email-templates";
import { stamp } from "./candidates";
import { deliverEmail, fmtDateTime, type MailOutcome } from "./outbox";

type Tx = Prisma.TransactionClient;

const userSelect = {
  id: true,
  email: true,
  active: true,
  activatedAt: true,
  lastLoginAt: true,
  activationTokens: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, expiresAt: true, usedAt: true, revokedAt: true, deliveryStatus: true, deliveryError: true } },
} satisfies Prisma.UserSelect;
const ivInclude = { user: { select: userSelect } } satisfies Prisma.InterviewerInclude;
type IvRow = Prisma.InterviewerGetPayload<{ include: typeof ivInclude }>;
type Counts = NonNullable<InterviewerDTO["counts"]>;

export function accountStatusOf(user: { active: boolean; activatedAt: Date | null } | null | undefined): InterviewerAccountStatus {
  if (!user) return "Inactive";
  if (!user.activatedAt) return "Pending activation";
  return user.active ? "Active" : "Inactive";
}

export function toInterviewerDTO(r: IvRow, counts?: Counts): InterviewerDTO {
  const t = r.user?.activationTokens[0];
  const now = Date.now();
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    title: r.title,
    department: r.department,
    skills: r.skills,
    domains: r.domains,
    experienceYears: r.experienceYears,
    availability: r.availability,
    maxPerWeek: r.maxPerWeek,
    bio: r.bio,
    canApproveJobs: r.canApproveJobs,
    accountStatus: accountStatusOf(r.user),
    activatedAt: r.user?.activatedAt ? stamp(r.user.activatedAt) : null,
    lastLoginAt: r.user?.lastLoginAt ? stamp(r.user.lastLoginAt) : null,
    invite:
      t && !r.user?.activatedAt
        ? { sentAt: stamp(t.createdAt), expiresAt: stamp(t.expiresAt), expired: t.expiresAt.getTime() <= now || !!t.revokedAt, delivery: t.deliveryStatus as "Not sent" | "Sent" | "Failed", deliveryError: t.deliveryError }
        : null,
    ...(counts && { counts }),
  };
}

/** Interview counts per interviewer: scheduled (upcoming), completed, awaiting feedback, all. */
async function countsFor(ids: string[]): Promise<Map<string, Counts>> {
  const out = new Map<string, Counts>(ids.map((id) => [id, { scheduled: 0, completed: 0, pendingFeedback: 0, total: 0 }]));
  if (!ids.length) return out;
  const rows = await prisma.interview.groupBy({ by: ["interviewerId", "status", "feedback"], where: { interviewerId: { in: ids } }, _count: { _all: true } });
  for (const r of rows) {
    const c = r.interviewerId ? out.get(r.interviewerId) : undefined;
    if (!c) continue;
    const n = r._count._all;
    c.total += n;
    if (r.status === "Scheduled") c.scheduled += n;
    if (r.status === "Completed") c.completed += n;
    if (r.status !== "Cancelled" && r.feedback === "Pending") c.pendingFeedback += n;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* HR: list / read                                                      */
/* ------------------------------------------------------------------ */
export async function listInterviewers(f: z.infer<typeof interviewerListQuerySchema> = {}) {
  const q = f.q?.trim();
  const rows = await prisma.interviewer.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] } : undefined,
    include: ivInclude,
    orderBy: { name: "asc" },
  });
  const counts = await countsFor(rows.map((r) => r.id));
  const has = (list: string[], v?: string) => !v || list.some((x) => x.toLowerCase() === v.toLowerCase());
  return rows
    .map((r) => toInterviewerDTO(r, counts.get(r.id)))
    .filter((r) => (!f.status || r.accountStatus === f.status) && has(r.skills, f.skill) && has(r.domains, f.domain));
}

export async function getInterviewer(id: string) {
  const r = await prisma.interviewer.findUnique({ where: { id }, include: ivInclude });
  if (!r) throw new ApiError(404, "Interviewer not found");
  const [counts, invites, interviews] = await Promise.all([
    countsFor([id]),
    r.user
      ? prisma.userActivationToken.findMany({ where: { userId: r.user.id }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, createdAt: true, expiresAt: true, usedAt: true, revokedAt: true, deliveryStatus: true, deliveryError: true } })
      : Promise.resolve([]),
    prisma.interview.findMany({
      where: { interviewerId: id },
      orderBy: { startsAt: "desc" },
      take: 100,
      select: { id: true, round: true, kind: true, startsAt: true, duration: true, status: true, feedback: true, provider: true, applicationId: true, candidate: { select: { id: true, name: true } }, application: { select: { job: { select: { title: true } } } } },
    }),
  ]);
  const now = Date.now();
  return {
    interviewer: toInterviewerDTO(r, counts.get(id)),
    invites: invites.map((t) => ({
      id: t.id,
      sentAt: stamp(t.createdAt),
      expiresAt: stamp(t.expiresAt),
      state: t.usedAt ? "Used" : t.revokedAt ? "Replaced" : t.expiresAt.getTime() <= now ? "Expired" : "Open",
      delivery: t.deliveryStatus,
      deliveryError: t.deliveryError,
    })),
    interviews: interviews.map((i) => ({ id: i.id, round: i.round, kind: i.kind, startsAt: i.startsAt.toISOString(), when: stamp(i.startsAt), duration: i.duration, status: i.status, feedback: i.feedback, provider: i.provider, applicationId: i.applicationId, candidateId: i.candidate.id, candidateName: i.candidate.name, jobTitle: i.application.job.title })),
  };
}

/* ------------------------------------------------------------------ */
/* Activation links                                                     */
/* ------------------------------------------------------------------ */
/** Revokes any open link of the account and creates a new one (72 h). Returns the raw token (never stored). */
async function issueActivationToken(tx: Tx, userId: string, actor: SessionUser) {
  const now = new Date();
  await tx.userActivationToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
  const raw = newActivationToken();
  const row = await tx.userActivationToken.create({ data: { userId, tokenHash: hashToken(raw), expiresAt: new Date(now.getTime() + ACTIVATION_TTL_HOURS * 3_600_000), createdById: actor.id } });
  return { raw, row };
}

async function sendActivation(actor: SessionUser, t: { raw: string; row: { id: string; expiresAt: Date } }, to: { name: string; email: string }, origin: string, ip?: string | null): Promise<MailOutcome> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "default" }, select: { companyName: true } });
  const link = `${origin}/activate#token=${encodeURIComponent(t.raw)}`;
  const mail = activationEmail({ name: to.name, email: to.email, invitedBy: actor.name, companyName: org?.companyName, expiresAt: fmtDateTime(t.row.expiresAt), link });
  const stored = activationEmail({ name: to.name, email: to.email, invitedBy: actor.name, companyName: org?.companyName, expiresAt: fmtDateTime(t.row.expiresAt), link: "[link withheld: activation links are not stored]" });
  const res = await deliverEmail({ to: to.email, subject: mail.subject, text: mail.text, html: mail.html, kind: "activation", storedText: stored.text });
  await prisma.$transaction(async (tx) => {
    await tx.userActivationToken.update({ where: { id: t.row.id }, data: res.sent ? { deliveryStatus: "Sent", deliveryError: null } : { deliveryStatus: "Failed", deliveryError: res.error } });
    await audit(tx, actor, res.sent ? "Sent interviewer activation email" : "Interviewer activation email failed", `${to.name} <${to.email}>${res.sent ? "" : `: ${res.error}`}`, { ip });
  });
  return res;
}

async function assertEmailFree(tx: Tx | typeof prisma, email: string, exceptInterviewerId?: string) {
  const [u, iv] = await Promise.all([tx.user.findUnique({ where: { email }, select: { interviewerId: true } }), tx.interviewer.findUnique({ where: { email }, select: { id: true } })]);
  if ((u && u.interviewerId !== exceptInterviewerId) || (iv && iv.id !== exceptInterviewerId)) throw new ApiError(409, "An account with this email address already exists.");
}

/* ------------------------------------------------------------------ */
/* HR: create / update / delete / resend                                */
/* ------------------------------------------------------------------ */
/** A department from the catalogue (older aliases resolve to their current name). */
function catalogueDepartment(name: string) {
  const d = knownDepartment(name);
  if (!d) throw new ApiError(400, `Choose a department from the list (“${name}” isn't one).`);
  return d.name;
}

export async function createInterviewer(actor: SessionUser, raw: InterviewerCreateDTO, origin: string, ip?: string | null) {
  const canon = await canonicalExpertise(raw.skills, raw.domains);
  const input = { ...raw, email: raw.email.trim().toLowerCase(), department: catalogueDepartment(raw.department), skills: canon.skills!, domains: canon.domains! };
  await assertEmailFree(prisma, input.email);
  const { created, token } = await transaction(async (tx) => {
    await assertEmailFree(tx, input.email);
    const iv = await tx.interviewer.create({
      data: { name: input.name, email: input.email, phone: input.phone, title: input.title, department: input.department, skills: input.skills, domains: input.domains, experienceYears: input.experienceYears, maxPerWeek: input.maxPerWeek, bio: input.bio, canApproveJobs: input.canApproveJobs ?? false, availability: [] },
    });
    // The login account stays inactive (and has no password) until the invitee activates it.
    const user = await tx.user.create({ data: { email: input.email, name: input.name, title: input.title, role: "interviewer", passwordHash: null, active: false, interviewerId: iv.id } });
    const token = await issueActivationToken(tx, user.id, actor);
    await audit(tx, actor, "Added interviewer", `${iv.name} · ${iv.title} (${iv.department}) <${iv.email}>`, { ip });
    return { created: iv, token };
  });
  const delivery = await sendActivation(actor, token, created, origin, ip);
  const r = await prisma.interviewer.findUniqueOrThrow({ where: { id: created.id }, include: ivInclude });
  return { interviewer: toInterviewerDTO(r, { scheduled: 0, completed: 0, pendingFeedback: 0, total: 0 }), delivery };
}

export async function updateInterviewer(actor: SessionUser, id: string, raw0: InterviewerUpdateDTO, origin: string, ip?: string | null) {
  const canon = await canonicalExpertise(raw0.skills, raw0.domains);
  const raw = { ...raw0, ...(canon.skills && { skills: canon.skills }), ...(canon.domains && { domains: canon.domains }) };
  const input = raw.email === undefined ? raw : { ...raw, email: raw.email.trim().toLowerCase() };
  const { reissued, email, name } = await transaction(async (tx) => {
    const cur = await tx.interviewer.findUnique({ where: { id }, include: { user: { select: { id: true, activatedAt: true, active: true } } } });
    if (!cur) throw new ApiError(404, "Interviewer not found");
    const user = cur.user;
    const emailChanged = input.email !== undefined && input.email !== cur.email;
    if (emailChanged) {
      if (user?.activatedAt) throw new ApiError(409, "The sign-in email can't be changed after the account has been activated.");
      await assertEmailFree(tx, input.email!, id);
    }
    if (input.active !== undefined && user && !user.activatedAt) {
      throw new ApiError(409, "This account hasn't been activated yet, so it can't be activated or deactivated by HR. Resend the invitation, or delete the interviewer.");
    }
    if (input.active !== undefined && user && input.active !== user.active) {
      if (!input.active) {
        const upcoming = await tx.interview.count({ where: { interviewerId: id, status: "Scheduled" } });
        if (upcoming) throw new ApiError(409, `${cur.name} has ${upcoming} scheduled interview${upcoming === 1 ? "" : "s"}. Reschedule them with another interviewer or cancel them before deactivating the account.`);
      }
    }
    // older records may carry a department outside the catalogue: kept as is until someone changes it
    if (input.department !== undefined && input.department !== cur.department) input.department = catalogueDepartment(input.department);
    const { active, ...profile } = input;
    const iv = await tx.interviewer.update({ where: { id }, data: profile });
    if (user) {
      await tx.user.update({ where: { id: user.id }, data: { name: iv.name, title: iv.title, email: iv.email, ...(active !== undefined && { active }) } });
    }
    let reissued: Awaited<ReturnType<typeof issueActivationToken>> | null = null;
    if (emailChanged && user) reissued = await issueActivationToken(tx, user.id, actor);
    const changes = [
      ...Object.keys(profile).filter((k) => JSON.stringify((profile as Record<string, unknown>)[k]) !== JSON.stringify((cur as unknown as Record<string, unknown>)[k])),
      ...(active !== undefined && user && active !== user.active ? [active ? "reactivated" : "deactivated"] : []),
    ];
    await audit(tx, actor, active === false && user?.active ? "Deactivated interviewer" : active === true && user && !user.active ? "Reactivated interviewer" : "Updated interviewer", `${iv.name}${changes.length ? ` (${changes.join(", ")})` : ""}`, { ip });
    return { reissued, email: iv.email, name: iv.name };
  });
  const delivery = reissued ? await sendActivation(actor, reissued, { name, email }, origin, ip) : undefined;
  const r = await prisma.interviewer.findUniqueOrThrow({ where: { id }, include: ivInclude });
  return { interviewer: toInterviewerDTO(r, (await countsFor([id])).get(id)), ...(delivery && { delivery }) };
}

export async function resendInvitation(actor: SessionUser, id: string, origin: string, ip?: string | null) {
  const rl = await rateLimit(`activation-resend:${id}`, 5, 3600);
  if (!rl.ok) throw new ApiError(429, "This invitation has been resent too many times in the last hour. Try again later.");
  const iv = await prisma.interviewer.findUnique({ where: { id }, include: { user: { select: { id: true, activatedAt: true } } } });
  if (!iv) throw new ApiError(404, "Interviewer not found");
  if (!iv.user) throw new ApiError(409, "This interviewer has no login account.");
  if (iv.user.activatedAt) throw new ApiError(409, `${iv.name} has already activated their account.`);
  const userId = iv.user.id;
  const token = await transaction(async (tx) => {
    const t = await issueActivationToken(tx, userId, actor);
    await audit(tx, actor, "Resent interviewer invitation", `${iv.name} <${iv.email}> (previous link revoked)`, { ip });
    return t;
  });
  const delivery = await sendActivation(actor, token, iv, origin, ip);
  const r = await prisma.interviewer.findUniqueOrThrow({ where: { id }, include: ivInclude });
  return { interviewer: toInterviewerDTO(r, (await countsFor([id])).get(id)), delivery };
}

/** Only interviewers with no interview history can be deleted; otherwise deactivate them. */
export async function deleteInterviewer(actor: SessionUser, id: string, ip?: string | null) {
  return transaction(async (tx) => {
    const iv = await tx.interviewer.findUnique({ where: { id }, select: { id: true, name: true, email: true } });
    if (!iv) throw new ApiError(404, "Interviewer not found");
    const now = new Date();
    const [scheduled, pending, past, feedback] = await Promise.all([
      tx.interview.count({ where: { interviewerId: id, status: "Scheduled", startsAt: { gt: now } } }),
      tx.interview.count({ where: { interviewerId: id, status: { not: "Cancelled" }, feedback: "Pending", startsAt: { lte: now } } }),
      tx.interview.count({ where: { interviewerId: id, OR: [{ status: { in: ["Completed", "Cancelled"] } }, { feedback: "Submitted" }] } }),
      tx.feedback.count({ where: { interviewerId: id } }),
    ]);
    if (scheduled || pending || past || feedback) {
      const parts = [
        scheduled && `${scheduled} scheduled interview${scheduled === 1 ? "" : "s"}`,
        pending && `${pending} interview${pending === 1 ? "" : "s"} awaiting feedback`,
        (past || feedback) && "past interviews and feedback that must be kept for the hiring record",
      ].filter(Boolean);
      throw new ApiError(409, `${iv.name} can't be deleted: they have ${parts.join(", ")}. ${scheduled || pending ? "Reschedule or cancel upcoming interviews first, or" : "You can"} deactivate the account instead.`, { scheduled, pendingFeedback: pending, history: past + feedback });
    }
    await tx.user.deleteMany({ where: { interviewerId: id } });
    await tx.interviewer.delete({ where: { id } });
    await audit(tx, actor, "Removed interviewer", `${iv.name} <${iv.email}>`, { ip });
    return { ok: true as const };
  });
}

/* ------------------------------------------------------------------ */
/* Public: activation                                                   */
/* ------------------------------------------------------------------ */
type TokenRow = { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date; user: { activatedAt: Date | null } };
function tokenError(t: TokenRow | null): ApiError | null {
  if (!t) return new ApiError(404, "This activation link is invalid. Check that you copied the whole link from the email.");
  if (t.usedAt || t.user.activatedAt) return new ApiError(410, "This activation link has already been used. Sign in with your email and password.", { reason: "used" });
  if (t.revokedAt) return new ApiError(410, "This activation link was replaced by a newer one. Use the most recent invitation email.", { reason: "replaced" });
  if (t.expiresAt.getTime() <= Date.now()) return new ApiError(410, "This activation link has expired. Ask your HR team to send a new invitation.", { reason: "expired" });
  return null;
}

async function limitActivation(ip: string | null | undefined) {
  const rl = await rateLimit(`activation:ip:${ip ?? "unknown"}`, 30, 600);
  if (!rl.ok) throw new ApiError(429, "Too many attempts. Try again in a few minutes.");
}

export async function checkActivation(token: string, ip?: string | null) {
  await limitActivation(ip);
  const t = await prisma.userActivationToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { select: { name: true, email: true, activatedAt: true } } } });
  const err = tokenError(t);
  if (err) throw err;
  return { name: t!.user.name, email: t!.user.email, expiresAt: t!.expiresAt.toISOString() };
}

export async function activateAccount(input: ActivateDTO, ip?: string | null) {
  await limitActivation(ip);
  const tokenHash = hashToken(input.token);
  const t = await prisma.userActivationToken.findUnique({ where: { tokenHash }, include: { user: { select: { id: true, name: true, email: true, activatedAt: true, role: true } } } });
  const err = tokenError(t);
  if (err) throw err;
  if (input.password.trim().toLowerCase() === t!.user.email.toLowerCase()) throw new ApiError(400, "Don't use your email address as your password.");
  const passwordHash = await bcrypt.hash(input.password, 12);
  await transaction(async (tx) => {
    const now = new Date();
    // Single use: only one request can claim the open, unexpired token.
    const claimed = await tx.userActivationToken.updateMany({ where: { id: t!.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (claimed.count === 0) {
      const again = await tx.userActivationToken.findUnique({ where: { tokenHash }, include: { user: { select: { activatedAt: true } } } });
      throw tokenError(again) ?? new ApiError(409, "This activation link can't be used. Ask your HR team for a new invitation.");
    }
    await tx.user.update({ where: { id: t!.user.id }, data: { passwordHash, active: true, activatedAt: now, failedLogins: 0, lockedUntil: null } });
    await tx.userActivationToken.updateMany({ where: { userId: t!.user.id, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    await audit(tx, { label: `Interviewer · ${t!.user.name}` }, "Activated account", t!.user.email, { ip });
  });
  log.info("account activated", { userId: t!.user.id });
  return { ok: true as const, email: t!.user.email };
}

/* ------------------------------------------------------------------ */
/* Interviewer: own profile                                             */
/* ------------------------------------------------------------------ */
export async function getMyInterviewer(user: SessionUser) {
  if (!user.interviewerId) throw new ApiError(404, "No interviewer profile is linked to this account.");
  const r = await prisma.interviewer.findUnique({ where: { id: user.interviewerId }, include: ivInclude });
  if (!r) throw new ApiError(404, "No interviewer profile is linked to this account.");
  return toInterviewerDTO(r, (await countsFor([r.id])).get(r.id));
}

export async function updateMyInterviewer(user: SessionUser, patch0: z.infer<typeof myInterviewerSchema>, ip?: string | null) {
  if (!user.interviewerId) throw new ApiError(404, "No interviewer profile is linked to this account.");
  const id = user.interviewerId;
  // only what an interviewer may change about themselves (never e.g. the job-approval permission)
  const { skills, domains, bio, maxPerWeek, availability } = patch0;
  const canon = await canonicalExpertise(skills, domains);
  const patch = Object.fromEntries(Object.entries({ skills: canon.skills, domains: canon.domains, bio, maxPerWeek, availability }).filter(([, v]) => v !== undefined)) as typeof patch0;
  await transaction(async (tx) => {
    const iv = await tx.interviewer.update({ where: { id }, data: patch });
    await audit(tx, user, patch.availability ? "Updated availability" : "Updated interviewer profile", `${iv.name}${patch.availability ? ` · ${patch.availability.length} weekly slots` : ""}`, { ip });
  });
  return getMyInterviewer(user);
}
