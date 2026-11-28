import "server-only";
import { PrismaClient, type Prisma } from "@prisma/client";

// One PrismaClient per server process (Next dev hot-reload would otherwise leak connections).
const g = globalThis as unknown as { __prisma?: PrismaClient };
export const prisma = g.__prisma ?? new PrismaClient({ log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
if (process.env.NODE_ENV !== "production") g.__prisma = prisma;

type TxFn<T> = (tx: Prisma.TransactionClient) => Promise<T>;
/**
 * Interactive transaction with explicit limits. Prisma's 5 s default is too tight when the app is
 * far from the database (e.g. local dev against a remote region); deploy the app in the same
 * region as the database. TX_TIMEOUT_MS can tune it.
 */
export function transaction<T>(fn: TxFn<T>, opts: { isolationLevel?: Prisma.TransactionIsolationLevel } = {}) {
  return prisma.$transaction(fn, { timeout: Number(process.env.TX_TIMEOUT_MS) || 20_000, maxWait: 10_000, ...opts });
}
