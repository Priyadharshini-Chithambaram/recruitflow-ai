import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { rateLimit } from "../rate-limit";
import type { SessionUser } from "../session";

/* ------------------------------ profile ------------------------------ */
export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name (at least 2 characters).").max(120),
  title: z.string().trim().max(120).default(""),
}).strict();

/** Name and job title of the signed-in user. The email is the sign-in identity and isn't changed here. */
export async function updateProfile(user: SessionUser, input: z.infer<typeof profileSchema>, ip?: string | null) {
  const u = await prisma.user.update({ where: { id: user.id }, data: { name: input.name, title: input.title }, select: { name: true, title: true, email: true } });
  await audit(prisma, { ...user, name: u.name }, "Updated profile", `${u.email}: name "${u.name}", title "${u.title}"`, { ip });
  return u;
}

/* ------------------------------ password ------------------------------ */
export const MIN_PASSWORD = 10;
export const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(200),
  newPassword: z.string().min(MIN_PASSWORD, `The new password must be at least ${MIN_PASSWORD} characters.`).max(200),
}).strict();

/** Change the signed-in user's password after verifying the current one. Rate-limited. */
export async function changePassword(user: SessionUser, input: z.infer<typeof passwordSchema>, ip?: string | null) {
  const rl = await rateLimit(`password-change:${user.id}`, 5, 900);
  if (!rl.ok) throw new ApiError(429, "Too many password change attempts. Try again in 15 minutes.");
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true, email: true } });
  if (!row) throw new ApiError(401, "Your session has expired. Please sign in again.");
  if (!row.passwordHash || !(await bcrypt.compare(input.currentPassword, row.passwordHash))) {
    await audit(prisma, user, "Password change failed", `${row.email}: wrong current password`, { ip });
    throw new ApiError(400, "Your current password is incorrect.");
  }
  if (input.newPassword === input.currentPassword) throw new ApiError(400, "The new password must be different from the current one.");
  if (input.newPassword.trim().toLowerCase() === row.email.toLowerCase()) throw new ApiError(400, "Don't use your email address as your password.");
  const passwordHash = await bcrypt.hash(input.newPassword, 12);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0, lockedUntil: null } });
  await audit(prisma, user, "Changed password", row.email, { ip });
  return { ok: true as const };
}

/* ------------------------------ company settings ------------------------------ */
export const companySchema = z.object({
  companyName: z.string().trim().min(1, "Enter the company name.").max(160),
  careersUrl: z.string().trim().max(300).default(""),
  currency: z.string().trim().min(1).max(40),
  timeZone: z.string().trim().min(1).max(80),
}).strict();

export async function getCompany() {
  const s = await prisma.orgSettings.findUnique({ where: { id: "default" } });
  return {
    companyName: s?.companyName ?? "",
    careersUrl: s?.careersUrl ?? "",
    currency: s?.currency ?? "INR (₹)",
    timeZone: s?.timeZone ?? "Asia/Kolkata (UTC+5:30)",
    updatedAt: s?.updatedAt.toISOString() ?? null,
    updatedBy: s?.updatedBy ?? "",
  };
}

export async function saveCompany(user: SessionUser, input: z.infer<typeof companySchema>, ip?: string | null) {
  await prisma.orgSettings.upsert({ where: { id: "default" }, create: { id: "default", ...input, updatedBy: user.name }, update: { ...input, updatedBy: user.name } });
  await audit(prisma, user, "Updated company settings", `${input.companyName} · ${input.currency} · ${input.timeZone}`, { ip });
  return getCompany();
}
