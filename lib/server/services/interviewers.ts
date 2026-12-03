import "server-only";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { rateLimit } from "../rate-limit";
import { sendMail } from "../email";
import { activationEmail } from "../email-templates";
import { hashToken, newInviteToken } from "../tokens";
import { DEFAULT_TZ, utcToZoned } from "../time";
import { log } from "../logger";
import type { SessionUser } from "../session";
import { MIN_PASSWORD } from "./account";
import { stamp } from "./candidates";

/** How long an activation link stays valid. */
export const ACTIVATION_TTL_HOURS = 72;

/* --------------------------------- schemas --------------------------------- */
const s = (max: number) => z.string().trim().max(max);
const slot = z.string().regex(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)-\d{2}:\d{2}$/, "Invalid availability slot");

export const interviewerInputSchema = z
  .object({
    name: s(120).min(2, "Interviewer full name is required"),
    email: s(254).email("Valid email address is required").transform((e) => e.toLowerCase()),
    title: s(120).min(1, "Job title is required"),
    department: s(80).min(1, "Department is required"),
    experienceYears: z.coerce.number().int().min(0, "Experience cannot be negative").max(60),
    skills: z.array(s(60).min(1)).min(1, "At least one skill is required").max(50),
    domains: z.array(s(80).min(1)).min(1, "At least one domain is required").max(20),
    bio: s(2000).default(""),
    availability: z.array(slot).max(100).default([]),
  })
  .strict();
export const interviewerPatchSchema = interviewerInputSchema.partial().strict();
export type InterviewerInput = z.infer<typeof interviewerInputSchema>;

export const activateSchema = z
  .object({
    token: z.string().min(10).max(200),
    password: z.string().min(MIN_PASSWORD, `Password must be at least ${MIN_PASSWORD} characters.`).max(200),
    confirmPassword: z.string().max(200),
  })
  .strict()
  .refine((v) => v.password === v.confirmPassword, { message: "Passwords do not match.", path: ["confirmPassword"] });

/* --------------------------------- mapping --------------------------------- */
export type AccountStatus = "Active" | "Pending activation" | "Invite expired" | "Disabled" | "No account";

const withRels = {
  user: { select: { id: true, active: true, activatedAt: true, activationTokenHash: true, activationExpiresAt: true, activationSentAt: true } },
  interviews: { select: { status: true, feedback: true, startsAt: true, timezone: true } },
  _count: { select: { feedbacks: true } },
} satisfies Prisma.InterviewerInclude;
type Row = Prisma.InterviewerGetPayload<{ include: typeof withRels }>;

function accountStatus(u: Row["user"]): AccountStatus {
  if (!u) return "No account";
  if (u.active) return "Active";
  if (!u.activationTokenHash) return "Disabled";
  return u.activationExpiresAt && u.activationExpiresAt > new Date() ? "Pending activation" : "Invite expired";
}

function toDTO(r: Row) {
  const now = new Date();
  const scheduled = r.interviews.filter((i) => i.status === "Scheduled");
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    title: r.title,
    department: r.department,
    skills: r.skills,
    domains: r.domains,
    experienceYears: r.experienceYears,
    availability: r.availability,
    bio: r.bio,
    account: {
      status: accountStatus(r.user),
      invitedAt: r.user?.activationSentAt ? stamp(r.user.activationSentAt) : undefined,
      activatedAt: r.user?.activatedAt ? stamp(r.user.activatedAt) : undefined,
    },
    stats: {
      upcoming: scheduled.filter((i) => i.startsAt >= now).length,
      overdue: scheduled.filter((i) => i.startsAt < now).length,
      feedback: r._count.feedbacks,
    },
    /** scheduled interview dates (interviewer's zone) — used for the weekly-load part of recommendations */
    scheduledDates: scheduled.map((i) => utcToZoned(i.startsAt, i.timezone || DEFAULT_TZ).date),
  };
}
export type InterviewerDTO = ReturnType<typeof toDTO>;

/* ------------------------------- HR operations ------------------------------- */
export async function listInterviewers() {
  const rows = await prisma.interviewer.findMany({ include: withRels, orderBy: { createdAt: "desc" } });
  return rows.map(toDTO);
}

async function getDTO(id: string) {
  const r = await prisma.interviewer.findUnique({ where: { id }, include: withRels });
  if (!r) throw new ApiError(404, "Interviewer not found");
  return toDTO(r);
}

async function assertEmailFree(email: string, exceptInterviewerId?: string) {
  const [iv, u] = await Promise.all([
    prisma.interviewer.findUnique({ where: { email }, select: { id: true } }),
    prisma.user.findUnique({ where: { email }, select: { interviewerId: true } }),
  ]);
  if ((iv && iv.id !== exceptInterviewerId) || (u && (!exceptInterviewerId || u.interviewerId !== exceptInterviewerId))) {
    throw new ApiError(409, "An account with this email address already exists.");
  }
}

/** A fresh one-time token: the raw value goes in the email, only its hash is stored. */
function newActivation() {
  const token = newInviteToken();
  return { token, data: { activationTokenHash: hashToken(token), activationExpiresAt: new Date(Date.now() + ACTIVATION_TTL_HOURS * 3600_000) } };
}

const activationLink = (origin: string, token: string) => `${origin}/activate?token=${encodeURIComponent(token)}`;

/** Email the activation link. Delivery is recorded in the outbox (without the link) and the audit log. */
async function sendActivation(actor: SessionUser, iv: { id: string; name: string; email: string; title: string }, token: string, expiresAt: Date, origin: string, ip?: string | null) {
  const content = (link: string) => activationEmail({ name: iv.name, email: iv.email, title: iv.title, invitedBy: actor.name, expiresAt: `${stamp(expiresAt)} IST`, link });
  const mail = content(activationLink(origin, token));
  let res: Awaited<ReturnType<typeof sendMail>>;
  try {
    res = await sendMail({ to: iv.email, subject: mail.subject, text: mail.text, html: mail.html });
  } catch (e) {
    res = { ok: false, error: "Email could not be sent (unexpected error).", transient: true, attempts: 1 };
    log.error("activation email crashed", { interviewerId: iv.id, err: e instanceof Error ? e.name : "unknown" });
  }
  const stored = content("[link withheld: activation links are not stored]");
  await transaction(async (tx) => {
    await tx.emailOutbox.create({
      data: { to: iv.email, subject: stored.subject, text: stored.text, status: res.ok ? "Sent" : "Failed", attempts: res.attempts, lastError: res.ok ? null : res.error, sentAt: res.ok ? new Date() : null },
    });
    if (res.ok) await tx.user.update({ where: { interviewerId: iv.id }, data: { activationSentAt: new Date() } });
    await audit(tx, actor, res.ok ? "Sent account activation email" : "Account activation email failed", `${iv.name} <${iv.email}>${res.ok ? "" : `: ${res.error}`}`, { ip });
  });
  return res.ok ? { sent: true as const } : { sent: false as const, error: res.error };
}

/** Interviewer profile + inactive login account in one transaction, then the activation email. */
export async function createInterviewer(actor: SessionUser, input: InterviewerInput, origin: string, ip?: string | null) {
  await assertEmailFree(input.email);
  const { token, data: activation } = newActivation();
  // Placeholder password nobody knows; the account is inactive until the invitee sets their own.
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
  const iv = await transaction(async (tx) => {
    const created = await tx.interviewer.create({ data: input });
    await tx.user.create({
      data: { email: input.email, name: input.name, title: input.title, role: "interviewer", passwordHash, active: false, interviewerId: created.id, ...activation },
    });
    await audit(tx, actor, "Added interviewer", `${created.name} · ${created.title} (${created.department})`, { ip });
    return created;
  });
  const invite = await sendActivation(actor, iv, token, activation.activationExpiresAt, origin, ip);
  return { interviewer: await getDTO(iv.id), invite };
}

/** New activation link (the previous one stops working). Only for accounts not yet activated. */
export async function resendActivation(actor: SessionUser, id: string, origin: string, ip?: string | null) {
  const rl = await rateLimit(`activation-resend:${id}`, 5, 3600);
  if (!rl.ok) throw new ApiError(429, "Too many invitation emails for this interviewer. Try again later.");
  const iv = await prisma.interviewer.findUnique({ where: { id }, include: { user: { select: { id: true, active: true } } } });
  if (!iv) throw new ApiError(404, "Interviewer not found");
  if (iv.user?.active) throw new ApiError(409, "This account is already active.");
  const { token, data: activation } = newActivation();
  if (iv.user) {
    await prisma.user.update({ where: { id: iv.user.id }, data: activation });
  } else {
    const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
    await assertEmailFree(iv.email, iv.id);
    await prisma.user.create({ data: { email: iv.email, name: iv.name, title: iv.title, role: "interviewer", passwordHash, active: false, interviewerId: iv.id, ...activation } });
  }
  const invite = await sendActivation(actor, iv, token, activation.activationExpiresAt, origin, ip);
  return { interviewer: await getDTO(id), invite };
}

export async function updateInterviewer(actor: SessionUser, id: string, patch: z.infer<typeof interviewerPatchSchema>, ip?: string | null) {
  const current = await prisma.interviewer.findUnique({ where: { id }, select: { email: true } });
  if (!current) throw new ApiError(404, "Interviewer not found");
  if (patch.email && patch.email !== current.email) await assertEmailFree(patch.email, id);
  await transaction(async (tx) => {
    const iv = await tx.interviewer.update({ where: { id }, data: patch });
    // Keep the login account in step with the profile (name, title and sign-in email).
    await tx.user.updateMany({ where: { interviewerId: id }, data: { name: iv.name, title: iv.title, email: iv.email } });
    await audit(tx, actor, "Updated interviewer profile", iv.name, { ip });
  });
  return getDTO(id);
}

/** Removes the profile and its login. Refused while the interviewer has any interview on record. */
export async function deleteInterviewer(actor: SessionUser, id: string, ip?: string | null) {
  const iv = await prisma.interviewer.findUnique({ where: { id }, select: { name: true, _count: { select: { interviews: true, feedbacks: true } } } });
  if (!iv) throw new ApiError(404, "Interviewer not found");
  const open = await prisma.interview.count({ where: { interviewerId: id, OR: [{ status: "Scheduled" }, { status: "Completed", feedback: "Pending" }] } });
  if (open > 0) throw new ApiError(409, `Cannot delete: ${open} scheduled or pending interview(s) are assigned to this interviewer. Please reassign or complete them before deleting.`);
  if (iv._count.interviews > 0 || iv._count.feedbacks > 0) throw new ApiError(409, "Cannot delete: this interviewer has interview history that must be kept.");
  await transaction(async (tx) => {
    await tx.user.deleteMany({ where: { interviewerId: id } });
    await tx.interviewer.delete({ where: { id } });
    await audit(tx, actor, "Removed interviewer", iv.name, { ip });
  });
  return { ok: true as const };
}

/* ------------------------------ public activation ------------------------------ */
async function findPending(token: string) {
  const u = await prisma.user.findUnique({ where: { activationTokenHash: hashToken(token) }, select: { id: true, name: true, email: true, active: true, activationExpiresAt: true } });
  if (!u || u.active) throw new ApiError(404, "This activation link is invalid or has already been used.");
  if (!u.activationExpiresAt || u.activationExpiresAt <= new Date()) throw new ApiError(410, "This activation link has expired. Ask HR to send a new invitation.");
  return u;
}

async function limitByIp(ip: string | null | undefined) {
  const rl = await rateLimit(`activation:ip:${ip ?? "unknown"}`, 30, 600);
  if (!rl.ok) throw new ApiError(429, "Too many attempts. Try again in a few minutes.");
}

/** Checks the link before the password form is shown. */
export async function checkActivation(token: string, ip?: string | null) {
  await limitByIp(ip);
  const u = await findPending(token);
  return { name: u.name, email: u.email };
}

/** Sets the password and activates the account. The token is single-use. */
export async function activateAccount(raw: z.infer<typeof activateSchema>, ip?: string | null) {
  const input = activateSchema.parse(raw);
  await limitByIp(ip);
  const u = await findPending(input.token);
  if (input.password.trim().toLowerCase() === u.email) throw new ApiError(400, "Don't use your email address as your password.");
  const passwordHash = await bcrypt.hash(input.password, 12);
  // Conditional update so two concurrent submissions can't both consume the token.
  const done = await prisma.user.updateMany({
    where: { id: u.id, activationTokenHash: hashToken(input.token), active: false, activationExpiresAt: { gt: new Date() } },
    data: { passwordHash, active: true, activatedAt: new Date(), activationTokenHash: null, activationExpiresAt: null, failedLogins: 0, lockedUntil: null },
  });
  if (done.count === 0) throw new ApiError(404, "This activation link is invalid or has already been used.");
  await audit(prisma, { label: u.name }, "Activated account", u.email, { ip });
  return { ok: true as const, email: u.email };
}
