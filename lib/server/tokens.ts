import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

/** 32 bytes of CSPRNG output, URL-safe. Only its hash is ever stored for lookup. */
export const newInviteToken = () => `tf_${randomBytes(32).toString("base64url")}`;
/** Account activation link token (interviewers invited by HR). Only its hash is stored. */
export const newActivationToken = () => `act_${randomBytes(32).toString("base64url")}`;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const tokenHint = (token: string) => `${token.slice(0, 7)}…`;

/*
 * Sealed tokens: so a failed email can be retried with the SAME link (instead of minting a new one),
 * the token is kept encrypted (AES-256-GCM) on the invitation only until delivery succeeds; it is
 * cleared on delivery, start, revocation and expiry. The key is derived from INVITE_TOKEN_KEY, or
 * AUTH_SECRET when that isn't set, and never leaves the server. Lookups still use the SHA-256 hash.
 */
const SEAL_VERSION = "v1";
function sealKey(): Buffer {
  const secret = process.env.INVITE_TOKEN_KEY || process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("INVITE_TOKEN_KEY or AUTH_SECRET (16+ chars) is required to seal invitation tokens.");
  return Buffer.from(hkdfSync("sha256", secret, "talentflow", "invitation-token-seal", 32));
}

export function sealToken(token: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sealKey(), iv);
  const body = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return [SEAL_VERSION, iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** Returns the token, or null when the value is missing, tampered with or sealed under another key. */
export function unsealToken(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== SEAL_VERSION || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", sealKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
