import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ApiError } from "./errors";

/**
 * AES-256-GCM encryption for secrets stored in the database (meeting-provider credentials and OAuth tokens).
 * The key comes from CREDENTIALS_ENCRYPTION_KEY: 32 bytes, base64 or hex (`openssl rand -base64 32`).
 * Format: "v1:<iv b64>:<auth tag b64>:<ciphertext b64>".
 */
function key(): Buffer {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (!raw) throw new ApiError(503, "The server is missing CREDENTIALS_ENCRYPTION_KEY, so credentials can't be stored securely. Ask your administrator to set it (openssl rand -base64 32).");
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (k.length !== 32) throw new ApiError(503, "CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (base64 or hex).");
  return k;
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function decryptJson<T>(payload: string): T | null {
  if (!payload) return null;
  const [v, iv, tag, data] = payload.split(":");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8")) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // Wrong key (rotated) or tampered ciphertext: treat as not configured rather than crash.
    return null;
  }
}
