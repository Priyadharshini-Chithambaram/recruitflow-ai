import "server-only";
import type { MeetingProviderConfig } from "@prisma/client";
import { PROVIDER_IDS, PROVIDER_LABEL, type ProviderId } from "@/lib/validation/interview";
import { PROVIDER_FIELDS, providerConfigSchemas, type ProviderConfigDTO, type ProviderStatus } from "@/lib/validation/meeting-providers";
import { prisma } from "../db";
import { audit } from "../audit";
import { decryptJson, encryptJson, randomId, sign, verifySigned } from "../crypto";
import { ApiError } from "../errors";
import { forgetTokens, googleAuthUrl, googleExchangeCode, googleRevoke, meetingClient, ProviderError, type MeetingClient, type ProviderSecrets } from "../meetings/providers";
import type { SessionUser } from "../session";
import { stamp } from "./candidates";

export const googleRedirectUri = (origin: string) => `${origin}/api/settings/meeting-providers/google/callback`;
export const OAUTH_STATE_COOKIE = "tf_oauth_state";
const STATE_TTL_MS = 10 * 60_000;

async function load(p: ProviderId): Promise<{ row: MeetingProviderConfig | null; secrets: ProviderSecrets }> {
  const row = await prisma.meetingProviderConfig.findUnique({ where: { provider: p } });
  return { row, secrets: decryptJson<ProviderSecrets>(row?.secrets) ?? {} };
}

const requiredKeys = (p: ProviderId) => PROVIDER_FIELDS[p].map((f) => f.key);
const isConfigured = (p: ProviderId, s: ProviderSecrets) => requiredKeys(p).every((k) => !!(s as Record<string, unknown>)[k]);

function toDTO(p: ProviderId, row: MeetingProviderConfig | null, secrets: ProviderSecrets, origin: string): ProviderConfigDTO {
  const fields: Record<string, string> = {};
  const secretsSet: Record<string, boolean> = {};
  for (const f of PROVIDER_FIELDS[p]) {
    const v = String((secrets as Record<string, unknown>)[f.key] ?? "");
    if (f.secret) secretsSet[f.key] = !!v;
    else fields[f.key] = v;
  }
  const status = (row?.status ?? "not_connected") as ProviderStatus;
  return {
    provider: p,
    label: PROVIDER_LABEL[p],
    enabled: row?.enabled ?? false,
    status,
    statusMessage: row?.statusMessage ?? "",
    connectedAccount: row?.connectedAccount ?? "",
    lastCheckedAt: row?.lastCheckedAt ? stamp(row.lastCheckedAt) : null,
    updatedAt: row?.updatedAt ? stamp(row.updatedAt) : null,
    updatedBy: row?.updatedBy ?? "",
    fields,
    secretsSet,
    ...(p === "google" && { redirectUri: googleRedirectUri(origin) }),
    configured: isConfigured(p, secrets),
    ready: !!row?.enabled && status === "connected",
  };
}

export async function listProviders(origin: string) {
  return Promise.all(PROVIDER_IDS.map(async (p) => {
    const { row, secrets } = await load(p).catch(async (e) => {
      // Unreadable ciphertext (key changed): show the provider as broken instead of failing the whole page.
      if (e instanceof ApiError && e.status === 503) return { row: await prisma.meetingProviderConfig.findUnique({ where: { provider: p } }), secrets: {} as ProviderSecrets };
      throw e;
    });
    return toDTO(p, row, secrets, origin);
  }));
}

/** Lightweight status for the schedule dialog: which providers create meetings automatically. */
export async function providerReadiness(): Promise<Record<ProviderId, boolean>> {
  const rows = await prisma.meetingProviderConfig.findMany({ select: { provider: true, enabled: true, status: true } });
  const ready = (p: ProviderId) => rows.some((r) => r.provider === p && r.enabled && r.status === "connected");
  return { google: ready("google"), zoom: ready("zoom"), teams: ready("teams") };
}

async function persist(user: SessionUser, p: ProviderId, data: { secrets?: ProviderSecrets; enabled?: boolean; status?: ProviderStatus; statusMessage?: string; connectedAccount?: string; lastCheckedAt?: Date | null }) {
  const enc = data.secrets === undefined ? undefined : Object.keys(data.secrets).length ? encryptJson(data.secrets) : "";
  const fields = {
    ...(enc !== undefined && { secrets: enc }),
    ...(data.enabled !== undefined && { enabled: data.enabled }),
    ...(data.status && { status: data.status }),
    ...(data.statusMessage !== undefined && { statusMessage: data.statusMessage.slice(0, 500) }),
    ...(data.connectedAccount !== undefined && { connectedAccount: data.connectedAccount.slice(0, 254) }),
    ...(data.lastCheckedAt !== undefined && { lastCheckedAt: data.lastCheckedAt }),
    updatedById: user.id,
    updatedBy: user.name,
  };
  await prisma.meetingProviderConfig.upsert({ where: { provider: p }, create: { provider: p, ...fields }, update: fields });
}

/* ------------------------------ save credentials ------------------------------ */
export async function saveProvider(user: SessionUser, p: ProviderId, raw: unknown, origin: string, ip?: string | null) {
  const input = providerConfigSchemas[p].parse(raw) as Record<string, string | boolean | undefined>;
  const { row, secrets } = await load(p);
  const next: Record<string, string> = { ...(secrets as Record<string, string>) };
  for (const f of PROVIDER_FIELDS[p]) {
    const v = input[f.key];
    if (f.secret) {
      if (typeof v === "string" && v) next[f.key] = v; // blank = keep the stored secret
    } else if (typeof v === "string") next[f.key] = v;
  }
  for (const f of PROVIDER_FIELDS[p]) if (f.secret && !next[f.key]) throw new ApiError(400, `Enter the ${f.label.toLowerCase()}.`);
  const changed = PROVIDER_FIELDS[p].some((f) => next[f.key] !== (secrets as Record<string, string>)[f.key]);
  if (changed && p === "google") delete next.refreshToken; // a new OAuth client needs a new authorization
  if (changed) forgetTokens(p);
  const enabled = typeof input.enabled === "boolean" ? input.enabled : (row?.enabled ?? true);
  await persist(user, p, {
    secrets: next,
    enabled,
    ...(changed && { status: "not_connected" as const, statusMessage: p === "google" ? "Credentials saved. Connect your Google account." : "Credentials saved. Connect to verify them.", connectedAccount: "" }),
  });
  await audit(prisma, user, "Updated meeting provider settings", `${PROVIDER_LABEL[p]}${changed ? " · credentials changed" : ""} · ${enabled ? "enabled" : "disabled"}`, { ip });
  const l = await load(p);
  return toDTO(p, l.row, l.secrets, origin);
}

/* ------------------------------ connect / test / disconnect ------------------------------ */
async function verify(user: SessionUser, p: ProviderId, secrets: ProviderSecrets, ip: string | null | undefined, action: "Connected" | "Tested") {
  try {
    const { account } = await meetingClient(p).test(secrets);
    await persist(user, p, { status: "connected", statusMessage: action === "Connected" ? "Connected." : "Connection test passed.", connectedAccount: account, lastCheckedAt: new Date(), ...(action === "Connected" && { enabled: true }) });
    await audit(prisma, user, action === "Connected" ? "Connected meeting provider" : "Tested meeting provider", `${PROVIDER_LABEL[p]}${account ? ` · ${account}` : ""}`, { ip });
  } catch (e) {
    const msg = e instanceof ProviderError || e instanceof ApiError ? e.message : "The connection test failed unexpectedly.";
    await persist(user, p, { status: "error", statusMessage: msg, lastCheckedAt: new Date() });
    await audit(prisma, user, "Meeting provider check failed", `${PROVIDER_LABEL[p]}: ${msg.slice(0, 160)}`, { ip });
    throw new ApiError(502, msg);
  }
}

/** Zoom / Teams: verify the saved credentials and mark the provider connected. */
export async function connectProvider(user: SessionUser, p: ProviderId, origin: string, ip?: string | null) {
  if (p === "google") throw new ApiError(400, "Google Meet connects through Google sign-in: use “Connect with Google”.");
  const { secrets } = await load(p);
  if (!isConfigured(p, secrets)) throw new ApiError(400, `Save the ${PROVIDER_LABEL[p]} credentials first.`);
  forgetTokens(p);
  await verify(user, p, secrets, ip, "Connected");
  const l = await load(p);
  return toDTO(p, l.row, l.secrets, origin);
}

export async function testProvider(user: SessionUser, p: ProviderId, origin: string, ip?: string | null) {
  const { row, secrets } = await load(p);
  if (!row || row.status === "not_connected") throw new ApiError(409, `${PROVIDER_LABEL[p]} isn't connected yet.`);
  forgetTokens(p);
  await verify(user, p, secrets, ip, "Tested");
  const l = await load(p);
  return toDTO(p, l.row, l.secrets, origin);
}

export async function disconnectProvider(user: SessionUser, p: ProviderId, origin: string, ip?: string | null) {
  const { secrets } = await load(p).catch(() => ({ secrets: {} as ProviderSecrets }));
  if (p === "google" && secrets.refreshToken) await googleRevoke(secrets.refreshToken);
  forgetTokens(p);
  await persist(user, p, { secrets: {}, enabled: false, status: "not_connected", statusMessage: "Disconnected.", connectedAccount: "", lastCheckedAt: null });
  await audit(prisma, user, "Disconnected meeting provider", PROVIDER_LABEL[p], { ip });
  const l = await load(p);
  return toDTO(p, l.row, l.secrets, origin);
}

/* ------------------------------ Google OAuth ------------------------------ */
/** Returns the Google consent URL and the signed state cookie (bound to this user, 10 minutes, one use). */
export async function googleAuthorize(user: SessionUser, origin: string) {
  const { secrets } = await load("google");
  if (!secrets.clientId || !secrets.clientSecret) throw new ApiError(400, "Save the Google OAuth client ID and secret first.");
  const nonce = randomId();
  const cookie = sign(Buffer.from(JSON.stringify({ n: nonce, u: user.id, e: Date.now() + STATE_TTL_MS })).toString("base64url"));
  return { url: googleAuthUrl({ clientId: secrets.clientId }, googleRedirectUri(origin), nonce), cookie, maxAge: STATE_TTL_MS / 1000 };
}

export async function googleCallback(user: SessionUser, q: { code?: string | null; state?: string | null; error?: string | null }, cookie: string | undefined, origin: string, ip?: string | null) {
  const payload = verifySigned(cookie);
  let st: { n?: string; u?: string; e?: number } = {};
  try {
    st = payload ? JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) : {};
  } catch {
    st = {};
  }
  if (!st.n || !q.state || st.n !== q.state || st.u !== user.id || !st.e || st.e < Date.now()) {
    await audit(prisma, user, "Rejected Google OAuth callback", "state missing, expired or mismatched", { ip });
    throw new ApiError(400, "The Google sign-in couldn't be verified (it expired or was started in another session). Start “Connect with Google” again.");
  }
  if (q.error) {
    await persist(user, "google", { status: "error", statusMessage: q.error === "access_denied" ? "Google access was not granted." : `Google sign-in failed (${q.error.slice(0, 60)}).` });
    throw new ApiError(400, q.error === "access_denied" ? "Google access was not granted." : "Google sign-in failed.");
  }
  if (!q.code) throw new ApiError(400, "Google didn't return an authorization code.");
  const { secrets } = await load("google");
  if (!secrets.clientId || !secrets.clientSecret) throw new ApiError(400, "Save the Google OAuth client ID and secret first.");
  try {
    const { refreshToken, account } = await googleExchangeCode({ clientId: secrets.clientId, clientSecret: secrets.clientSecret }, q.code, googleRedirectUri(origin));
    forgetTokens("google");
    await persist(user, "google", { secrets: { ...secrets, refreshToken }, enabled: true, status: "connected", statusMessage: "Connected.", connectedAccount: account, lastCheckedAt: new Date() });
    await audit(prisma, user, "Connected meeting provider", `Google Meet${account ? ` · ${account}` : ""}`, { ip });
  } catch (e) {
    const msg = e instanceof ProviderError ? e.message : "Google sign-in failed unexpectedly.";
    await persist(user, "google", { status: "error", statusMessage: msg });
    throw new ApiError(502, msg);
  }
}

/* ------------------------------ used by scheduling ------------------------------ */
export type ConnectedProvider = { client: MeetingClient; secrets: ProviderSecrets };

/** The provider's client when it is enabled and connected, otherwise null (HR pastes a link instead). */
export async function connectedProvider(p: ProviderId): Promise<ConnectedProvider | null> {
  const { row, secrets } = await load(p);
  if (!row?.enabled || row.status !== "connected") return null;
  return { client: meetingClient(p), secrets };
}

/** Load a provider for an operation on an existing meeting (update / cancel), even if it was disabled since. */
export async function providerForExisting(p: ProviderId): Promise<ConnectedProvider> {
  const { row, secrets } = await load(p);
  if (!row || row.status === "not_connected" || !isConfigured(p, secrets)) throw new ProviderError(`${PROVIDER_LABEL[p]} is no longer connected, so the existing meeting can't be changed. Reconnect it in Settings → Meeting providers.`, true);
  return { client: meetingClient(p), secrets };
}

/** After an authorization failure, flag the provider so HR sees "reconnect required". */
export async function flagProviderError(p: ProviderId, e: unknown) {
  if (e instanceof ProviderError && e.reconnect) {
    await prisma.meetingProviderConfig.update({ where: { provider: p }, data: { status: "error", statusMessage: e.message.slice(0, 500), lastCheckedAt: new Date() } }).catch(() => undefined);
  }
}
