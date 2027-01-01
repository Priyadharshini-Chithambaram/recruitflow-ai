import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "./errors";

/*
 * Secrets at rest (meeting-provider credentials and OAuth tokens): AES-256-GCM with a key derived from
 * CREDENTIALS_ENCRYPTION_KEY (32 bytes, base64 or hex: `openssl rand -base64 32`). The key lives only
 * in the server environment. Ciphertext format: "v1.<iv>.<tag>.<data>" (base64url), so the scheme can
 * be rotated later. Missing/invalid key → 503: nothing is ever stored in plain text.
 */
const VERSION = "v1";

function encryptionKey(): Buffer {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!raw) throw new ApiError(503, "The server is missing CREDENTIALS_ENCRYPTION_KEY, so provider credentials can't be stored securely. Ask your administrator to set it (openssl rand -base64 32).");
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (k.length !== 32) throw new ApiError(503, "CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters).");
  return Buffer.from(hkdfSync("sha256", k, "talentflow", "provider-credentials", 32));
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return [VERSION, iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Returns null for empty input; throws 503 when the stored value can't be decrypted (wrong key or tampered). */
export function decryptJson<T>(payload: string | null | undefined): T | null {
  if (!payload) return null;
  const [v, iv, tag, data] = payload.split(".");
  if (v !== VERSION || !iv || !tag || !data) throw new ApiError(503, "Stored provider credentials are unreadable. Disconnect the provider and connect it again.");
  try {
    const d = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8")) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(503, "Stored provider credentials can't be decrypted (was CREDENTIALS_ENCRYPTION_KEY changed?). Disconnect the provider and connect it again.");
  }
}

/* ------------------------------ signed values (OAuth state) ------------------------------ */
function signingKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new ApiError(503, "AUTH_SECRET (16+ characters) is required.");
  return Buffer.from(hkdfSync("sha256", secret, "talentflow", "oauth-state", 32));
}

/** `payload.signature` (HMAC-SHA256, base64url). */
export function sign(payload: string): string {
  return `${payload}.${createHmac("sha256", signingKey()).update(payload).digest("base64url")}`;
}

/** The payload when the signature is valid, otherwise null (constant-time compare). */
export function verifySigned(value: string | null | undefined): string | null {
  if (!value) return null;
  const i = value.lastIndexOf(".");
  if (i <= 0) return null;
  const payload = value.slice(0, i);
  const want = Buffer.from(createHmac("sha256", signingKey()).update(payload).digest("base64url"));
  const got = Buffer.from(value.slice(i + 1));
  return got.length === want.length && timingSafeEqual(got, want) ? payload : null;
}

export const randomId = (bytes = 24) => randomBytes(bytes).toString("base64url");
