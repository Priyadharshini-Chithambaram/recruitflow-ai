import "server-only";
import type { z } from "zod";
import {
  GOOGLE_CALLBACK_PATH,
  PROVIDER_FIELDS,
  PROVIDER_IDS,
  PROVIDER_LABEL,
  notReadyMessage,
  type ProviderId,
  type ProviderReadiness,
  type ProviderStatus,
  type ProviderView,
  type providerConfigSchema,
} from "@/lib/validation/meeting-providers";
import { prisma } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { log } from "../logger";
import { decryptJson, encryptJson } from "../crypto";
import type { SessionUser } from "../session";
import { ProviderError, clients, forgetTokens, googleAuthUrl, googleExchangeCode, type GoogleSecrets, type MeetingIds, type MeetingSpec, type Secrets } from "../meetings/providers";

type Row = Awaited<ReturnType<typeof prisma.meetingProviderConfig.findUnique>> & object;

export const isProviderId = (v: string): v is ProviderId => (PROVIDER_IDS as readonly string[]).includes(v);
export function assertProviderId(v: string): ProviderId {
  if (!isProviderId(v)) throw new ApiError(404, "Unknown meeting provider");
  return v;
}

const loadRow = (id: ProviderId) => prisma.meetingProviderConfig.findUnique({ where: { provider: id } });
const secretsOf = (row: Row | null): Secrets => (row ? (decryptJson<Secrets>(row.secrets) ?? {}) : {});
const isConfigured = (id: ProviderId, s: Secrets) => PROVIDER_FIELDS[id].every((f) => !!(s as Record<string, string | undefined>)[f.key]?.trim());

/** Default Redirect URI for the Google OAuth client: APP_URL (or the request origin) + the callback path. */
export const defaultRedirectUri = (origin: string) => `${(process.env.APP_URL?.trim().replace(/\/$/, "") || origin).replace(/\/$/, "")}${GOOGLE_CALLBACK_PATH}`;

function toView(id: ProviderId, row: Row | null, origin: string): ProviderView {
  const s = secretsOf(row);
  const values: Record<string, string> = {};
  const secretsSet: Record<string, boolean> = {};
  for (const f of PROVIDER_FIELDS[id]) {
    const v = (s as Record<string, string | undefined>)[f.key] ?? "";
    if (f.secret) secretsSet[f.key] = !!v;
    else values[f.key] = v;
  }
  if (id === "google" && !values.redirectUri) values.redirectUri = defaultRedirectUri(origin);
  const status = (row?.status ?? "not_connected") as ProviderStatus;
  const enabled = row?.enabled ?? false;
  return {
    id,
    label: PROVIDER_LABEL[id],
    enabled,
    status,
    statusMessage: row?.statusMessage ?? "",
    connectedAccount: row?.connectedAccount ?? "",
    lastCheckedAt: row?.lastCheckedAt?.toISOString() ?? null,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
    updatedBy: row?.updatedBy ?? "",
    values,
    secretsSet,
    configured: isConfigured(id, s),
    oauth: id === "google",
    authorized: id !== "google" || !!s.refreshToken,
    ready: enabled && status === "connected",
  };
}

export async function listProviders(origin: string): Promise<ProviderView[]> {
  const rows = await prisma.meetingProviderConfig.findMany();
  return PROVIDER_IDS.map((id) => toView(id, rows.find((r) => r.provider === id) ?? null, origin));
}

/** What the scheduling form needs to know: which providers can be picked (no credentials). */
export async function providerReadiness(): Promise<ProviderReadiness[]> {
  const rows = await prisma.meetingProviderConfig.findMany({ select: { provider: true, enabled: true, status: true, statusMessage: true, secrets: true } });
  return PROVIDER_IDS.map((id) => {
    const r = rows.find((x) => x.provider === id);
    const configured = !!r && isConfigured(id, decryptJson<Secrets>(r.secrets) ?? {});
    const status = (r?.status ?? "not_connected") as ProviderStatus;
    const enabled = r?.enabled ?? false;
    const ready = enabled && status === "connected";
    const label = PROVIDER_LABEL[id];
    const message = ready
      ? `${label} is connected.`
      : !configured || status === "not_connected"
        ? notReadyMessage(label)
        : status === "error"
          ? `${label} has a connection error${r?.statusMessage ? ` (${r.statusMessage})` : ""}. Fix it in Meeting Provider Settings before scheduling this interview.`
          : `${label} is disabled. Enable it in Meeting Provider Settings before scheduling this interview.`;
    return { id, label, enabled, configured, status, ready, message };
  });
}

/* --------------------------------- saving --------------------------------- */
function validateValues(id: ProviderId, s: Secrets) {
  if (id === "google" && s.redirectUri) {
    let u: URL;
    try {
      u = new URL(s.redirectUri);
    } catch {
      throw new ApiError(400, "The Redirect URI must be a full URL.");
    }
    const local = ["localhost", "127.0.0.1"].includes(u.hostname);
    if (u.protocol !== "https:" && !local) throw new ApiError(400, "The Redirect URI must use https://.");
    if (u.pathname !== GOOGLE_CALLBACK_PATH) throw new ApiError(400, `The Redirect URI must end with ${GOOGLE_CALLBACK_PATH} (TalentFlow's Google callback).`);
  }
  if (id === "teams" && s.organizer && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.organizer)) throw new ApiError(400, "The organizer mailbox must be an email address.");
}

export async function saveProvider(user: SessionUser, id: ProviderId, input: z.infer<typeof providerConfigSchema>, origin: string, ip?: string | null) {
  const row = await loadRow(id);
  const before = secretsOf(row);
  const next: Secrets = { ...before };
  let credsChanged = false;
  for (const f of PROVIDER_FIELDS[id]) {
    const v = input.values[f.key];
    if (v === undefined || (f.secret && v === "")) continue; // blank secret = keep the stored one
    if ((before as Record<string, string | undefined>)[f.key] !== v) credsChanged = true;
    (next as Record<string, string>)[f.key] = v;
  }
  validateValues(id, next);
  if (input.enabled && !isConfigured(id, next)) throw new ApiError(400, `Fill in every ${PROVIDER_LABEL[id]} field before enabling it.`);
  if (credsChanged) {
    // New credentials must be proven again; a Google authorization belongs to the old OAuth client.
    if (id === "google") delete next.refreshToken;
    forgetTokens(id);
  }
  const data = {
    enabled: input.enabled ?? row?.enabled ?? false,
    secrets: encryptJson(next),
    updatedBy: user.name,
    ...(credsChanged && { status: "not_connected", statusMessage: id === "google" ? "Credentials saved. Click Connect to authorize the Google account." : "Credentials saved. Click Test Connection to verify them.", connectedAccount: "", lastCheckedAt: null }),
  };
  await prisma.meetingProviderConfig.upsert({ where: { provider: id }, create: { provider: id, ...data }, update: data });
  const what = [credsChanged && "credentials", input.enabled !== undefined && input.enabled !== row?.enabled && (input.enabled ? "enabled" : "disabled")].filter(Boolean).join(", ") || "no changes";
  await audit(prisma, user, "Updated meeting provider", `${PROVIDER_LABEL[id]} · ${what}`, { ip });
  return toView(id, await loadRow(id), origin);
}

async function setStatus(id: ProviderId, status: ProviderStatus, statusMessage: string, account?: string) {
  await prisma.meetingProviderConfig.update({ where: { provider: id }, data: { status, statusMessage: statusMessage.slice(0, 500), lastCheckedAt: new Date(), ...(account !== undefined && { connectedAccount: account }) } });
}

/** Calls the provider with the stored credentials and records the outcome as the connection status. */
export async function testProvider(user: SessionUser, id: ProviderId, origin: string, ip?: string | null) {
  const row = await loadRow(id);
  const s = secretsOf(row);
  if (!row || !isConfigured(id, s)) throw new ApiError(400, `Save the ${PROVIDER_LABEL[id]} configuration first.`);
  if (id === "google" && !s.refreshToken) {
    await setStatus(id, "not_connected", "Not authorized yet. Click Connect and sign in with the company Google account.", "");
  } else {
    forgetTokens(id);
    try {
      const { account } = await clients[id].test(s);
      await setStatus(id, "connected", account ? `Connected as ${account}.` : "Connected.", account);
    } catch (e) {
      const msg = e instanceof ProviderError ? e.message : "Unexpected error while contacting the provider.";
      if (!(e instanceof ProviderError)) log.error("meeting provider test crashed", { provider: id, err: e instanceof Error ? e.message : String(e) });
      await setStatus(id, "error", msg);
    }
  }
  const view = toView(id, await loadRow(id), origin);
  await audit(prisma, user, "Tested meeting provider", `${PROVIDER_LABEL[id]} · ${view.status === "connected" ? "connected" : view.statusMessage}`, { ip });
  return view;
}

/* ------------------------------ Google OAuth ------------------------------ */
export const OAUTH_STATE_COOKIE = "tf_meeting_oauth";

export async function googleAuthorization(state: string) {
  const s = secretsOf(await loadRow("google"));
  if (!isConfigured("google", s)) throw new ApiError(400, "Save the Google Meet Client ID, Client Secret and Redirect URI first.");
  return googleAuthUrl(s as GoogleSecrets, state);
}

export async function googleConnect(user: SessionUser, code: string, ip?: string | null) {
  const row = await loadRow("google");
  const s = secretsOf(row);
  if (!row || !isConfigured("google", s)) throw new ApiError(400, "Save the Google Meet configuration first.");
  try {
    const t = await googleExchangeCode(s as GoogleSecrets, code);
    const next = { ...s, refreshToken: t.refreshToken };
    forgetTokens("google");
    const { account } = await clients.google.test(next);
    await prisma.meetingProviderConfig.update({ where: { provider: "google" }, data: { secrets: encryptJson(next), enabled: true, status: "connected", statusMessage: `Connected as ${account}.`, connectedAccount: account, lastCheckedAt: new Date(), updatedBy: user.name } });
    await audit(prisma, user, "Connected meeting provider", `Google Meet · ${account}`, { ip });
    return account;
  } catch (e) {
    const msg = e instanceof ProviderError ? e.message : "Google authorization failed.";
    await setStatus("google", "error", msg);
    throw new ApiError(400, msg);
  }
}

/* ------------------------ meetings (used by interviews) ------------------------ */
/** Credentials of a provider that is enabled and connected, or a 409 explaining what to fix. */
export async function readyProvider(id: ProviderId): Promise<Secrets> {
  const row = await loadRow(id);
  const s = secretsOf(row);
  if (!row || !row.enabled || row.status !== "connected" || !isConfigured(id, s)) {
    const r = (await providerReadiness()).find((x) => x.id === id)!;
    throw new ApiError(409, r.message, { code: "provider_not_ready", provider: id });
  }
  return s;
}

/** Credentials when the provider is enabled and connected, otherwise null (the caller falls back to a manual link). */
export async function tryReadyProvider(id: ProviderId): Promise<Secrets | null> {
  const row = await loadRow(id);
  const s = secretsOf(row);
  return row && row.enabled && row.status === "connected" && isConfigured(id, s) ? s : null;
}

async function guard<T>(id: ProviderId, action: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ProviderError) {
      if (e.auth) await setStatus(id, "error", e.message).catch(() => undefined);
      throw e;
    }
    log.error("meeting provider call crashed", { provider: id, action, err: e instanceof Error ? e.message : String(e) });
    throw new ProviderError(`${PROVIDER_LABEL[id]}: unexpected error while trying to ${action} the meeting.`);
  }
}

export const createMeeting = (id: ProviderId, s: Secrets, m: MeetingSpec) => guard(id, "create", () => clients[id].create(s, m));
export const updateMeeting = (id: ProviderId, s: Secrets, ids: MeetingIds, m: MeetingSpec) => guard(id, "update", () => clients[id].update(s, ids, m));
/** Deletes the provider meeting. A meeting that's already gone counts as cancelled. */
export async function cancelMeeting(id: ProviderId, ids: MeetingIds): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ids.meetingId && !ids.eventId) return { ok: true };
  try {
    const s = secretsOf(await loadRow(id));
    if (!isConfigured(id, s)) return { ok: false, error: `${PROVIDER_LABEL[id]} is no longer configured, so the meeting could not be removed from it.` };
    await guard(id, "cancel", () => clients[id].cancel(s, ids));
    return { ok: true };
  } catch (e) {
    if (e instanceof ProviderError && e.notFound) return { ok: true };
    return { ok: false, error: e instanceof Error ? e.message : "The meeting could not be cancelled at the provider." };
  }
}
export { ProviderError };
