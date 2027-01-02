import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authConfig, type AppRole } from "./auth.config";
import { prisma } from "@/lib/server/db";
import { hit, isLimited } from "@/lib/server/rate-limit";

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Compared against for unknown emails so response time does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 12);

class RateLimited extends CredentialsSignin {
  code = "rate_limited";
}
class Locked extends CredentialsSignin {
  code = "locked";
}

const credsSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(200) });

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw, request) {
        const parsed = credsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;
        const ip = request?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
        // Failure-only limits: 30 failed attempts per IP and 10 per email per 10 minutes.
        const ipKey = `login-fail:ip:${ip}`;
        const emailKey = `login-fail:email:${email}`;
        if ((await isLimited(ipKey, 30)) || (await isLimited(emailKey, 10))) throw new RateLimited();
        const fail = () => Promise.all([hit(ipKey, 600), hit(emailKey, 600)]);

        const user = await prisma.user.findUnique({ where: { email } });
        // Inactive or not-yet-activated accounts (no password) get the same answer as unknown emails.
        if (!user || !user.active || !user.passwordHash) {
          await bcrypt.compare(password, DUMMY_HASH);
          await fail();
          return null;
        }
        if (user.lockedUntil && user.lockedUntil > new Date()) throw new Locked();
        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
          await fail();
          const failed = user.failedLogins + 1;
          const lock = failed >= MAX_FAILED;
          await prisma.user.update({
            where: { id: user.id },
            data: lock ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) } : { failedLogins: failed },
          });
          await prisma.auditLog.create({ data: { actorId: user.id, actor: user.name, action: lock ? "Account locked" : "Failed sign-in", target: user.email, ip } });
          return null;
        }
        await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
        await prisma.auditLog.create({ data: { actorId: user.id, actor: user.name, action: "Signed in", target: user.email, ip } });
        return { id: user.id, name: user.name, email: user.email, role: user.role as AppRole, interviewerId: user.interviewerId, title: user.title };
      },
    }),
  ],
});
