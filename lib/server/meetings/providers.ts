import "server-only";
import type { ProviderId } from "@/lib/validation/interview";
import { log } from "../logger";

/*
 * Meeting-provider API clients (plain fetch, no SDKs). Each client creates, moves and deletes one
 * meeting. Credentials come decrypted from MeetingProviderConfig and never leave the server; error
 * messages are HR-safe (no tokens, secrets or raw response bodies). Provider-side invitations are off
 * (no attendees, sendUpdates=none): TalentFlow sends its own emails.
 *
 *   Google Meet      OAuth 2.0 authorization code + refresh token; Calendar API event with a Meet conference
 *   Zoom             Server-to-Server OAuth (account credentials); Meetings API
 *   Microsoft Teams  Entra ID client credentials; Graph calendar event with isOnlineMeeting=true
 */

export type GoogleSecrets = { clientId: string; clientSecret: string; refreshToken?: string };
export type ZoomSecrets = { accountId: string; clientId: string; clientSecret: string; hostUser: string };
export type TeamsSecrets = { tenantId: string; clientId: string; clientSecret: string; organizer: string };
export type ProviderSecrets = Partial<GoogleSecrets & ZoomSecrets & TeamsSecrets>;

export type MeetingSpec = { title: string; description: string; startsAt: Date; endsAt: Date; timezone: string; /** idempotency key */ requestId: string };
export type MeetingRef = { meetingId: string | null; eventId: string | null };
export type CreatedMeeting = MeetingRef & { joinUrl: string };

/** `reconnect` = the stored authorization no longer works (expired / revoked): HR must reconnect. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public reconnect = false,
    public status?: number,
  ) {
    super(message);
  }
}

export type MeetingClient = {
  create(s: ProviderSecrets, m: MeetingSpec): Promise<CreatedMeeting>;
  update(s: ProviderSecrets, ref: MeetingRef, m: MeetingSpec): Promise<void>;
  cancel(s: ProviderSecrets, ref: MeetingRef): Promise<void>;
  /** Verifies the credentials with a harmless read; returns the account meetings are created under. */
  test(s: ProviderSecrets): Promise<{ account: string }>;
};

const TIMEOUT_MS = 15_000;
const LABEL: Record<ProviderId, string> = { google: "Google", zoom: "Zoom", teams: "Microsoft" };

type CallInit = { method?: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, string> };
async function call(p: ProviderId, op: string, url: string, init: CallInit = {}): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
  let body: string | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  }
  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? (body ? "POST" : "GET"), headers, body, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    log.warn("meeting_provider_network_error", { provider: p, op, err: e instanceof Error ? e.name : "unknown" });
    throw new ProviderError(`${LABEL[p]} could not be reached (${e instanceof Error && e.name === "TimeoutError" ? "timed out" : "network error"}). Try again.`);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    // Log only the status and the provider's error code: never the body, which can echo request data.
    const err = data.error as { status?: unknown; code?: unknown } | string | undefined;
    const code = String(typeof err === "object" && err ? (err.status ?? err.code ?? "") : (err ?? data.code ?? "")).slice(0, 60);
    log.warn("meeting_provider_http_error", { provider: p, op, status: res.status, code });
  }
  return { status: res.status, data };
}

const describe = (data: Record<string, unknown>) => {
  const e = data.error;
  const msg = typeof e === "object" && e ? (e as { message?: unknown }).message : (data.error_description ?? data.message ?? e);
  return typeof msg === "string" ? msg.replace(/\s+/g, " ").slice(0, 200) : "";
};
function fail(p: ProviderId, what: string, r: { status: number; data: Record<string, unknown> }): never {
  const detail = describe(r.data);
  const reconnect = r.status === 401 || r.data.error === "invalid_grant" || r.data.error === "invalid_client";
  throw new ProviderError(`${LABEL[p]} refused to ${what} (HTTP ${r.status}${detail ? `: ${detail}` : ""}).${reconnect ? " Reconnect the provider in Settings → Meeting providers." : ""}`, reconnect, r.status);
}
const isGone = (status: number) => status === 404 || status === 410;

/* ------------------------------ access-token cache ------------------------------ */
const tokens = new Map<string, { token: string; exp: number }>();
async function cachedToken(key: string, fetchToken: () => Promise<{ token: string; expiresIn: number }>) {
  const hit = tokens.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const t = await fetchToken();
  tokens.set(key, { token: t.token, exp: Date.now() + Math.max(60, t.expiresIn) * 1000 });
  return t.token;
}
/** Forget cached access tokens (after credentials change or a 401). */
export const forgetTokens = (p?: ProviderId) => {
  for (const k of [...tokens.keys()]) if (!p || k.startsWith(`${p}:`)) tokens.delete(k);
};

/* ------------------------------ Google ------------------------------ */
export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events"];
const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export function googleAuthUrl(s: { clientId: string }, redirectUri: string, state: string) {
  const q = new URLSearchParams({ client_id: s.clientId, redirect_uri: redirectUri, response_type: "code", scope: GOOGLE_SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Authorization code → refresh token + connected account email. */
export async function googleExchangeCode(s: { clientId: string; clientSecret: string }, code: string, redirectUri: string) {
  const r = await call("google", "exchange", "https://oauth2.googleapis.com/token", { form: { code, client_id: s.clientId, client_secret: s.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" } });
  if (r.status >= 400) fail("google", "complete the sign-in", r);
  const scope = String(r.data.scope ?? "");
  if (!scope.includes("calendar.events")) throw new ProviderError("Calendar access wasn't granted. Connect again and allow TalentFlow to manage calendar events.", true);
  const refreshToken = typeof r.data.refresh_token === "string" ? r.data.refresh_token : "";
  if (!refreshToken) throw new ProviderError("Google didn't return a refresh token. Remove TalentFlow from your Google account's third-party access, then connect again.", true);
  const access = String(r.data.access_token ?? "");
  const me = await call("google", "userinfo", "https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access}` } });
  return { refreshToken, account: typeof me.data.email === "string" ? me.data.email : "" };
}

export async function googleRevoke(refreshToken: string) {
  await call("google", "revoke", `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: "POST" }).catch(() => undefined);
}

function googleToken(s: ProviderSecrets) {
  if (!s.clientId || !s.clientSecret || !s.refreshToken) throw new ProviderError("Google Meet isn't connected. Connect it in Settings → Meeting providers.", true);
  return cachedToken(`google:${s.clientId}:${s.refreshToken.slice(-12)}`, async () => {
    const r = await call("google", "refresh", "https://oauth2.googleapis.com/token", { form: { client_id: s.clientId!, client_secret: s.clientSecret!, refresh_token: s.refreshToken!, grant_type: "refresh_token" } });
    if (r.status >= 400) fail("google", "renew access", r);
    return { token: String(r.data.access_token), expiresIn: Number(r.data.expires_in) || 3600 };
  });
}
const gTime = (d: Date, tz: string) => ({ dateTime: d.toISOString(), timeZone: tz });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function meetLink(ev: Record<string, unknown>): string | null {
  if (typeof ev.hangoutLink === "string") return ev.hangoutLink;
  const eps = (ev.conferenceData as { entryPoints?: { entryPointType?: string; uri?: string }[] } | undefined)?.entryPoints ?? [];
  return eps.find((e) => e.entryPointType === "video")?.uri ?? null;
}

const google: MeetingClient = {
  async create(s, m) {
    const auth = { Authorization: `Bearer ${await googleToken(s)}` };
    const r = await call("google", "create", `${GCAL}?conferenceDataVersion=1&sendUpdates=none`, {
      headers: auth,
      json: { summary: m.title, description: m.description, start: gTime(m.startsAt, m.timezone), end: gTime(m.endsAt, m.timezone), conferenceData: { createRequest: { requestId: m.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } },
    });
    if (r.status >= 400) fail("google", "create the meeting", r);
    const eventId = String(r.data.id ?? "");
    let link = meetLink(r.data);
    // The Meet conference can be created asynchronously ("pending"): poll the event briefly.
    for (let i = 0; !link && i < 4; i++) {
      await sleep(750);
      const g = await call("google", "poll", `${GCAL}/${encodeURIComponent(eventId)}`, { headers: auth });
      if (g.status < 400) link = meetLink(g.data);
    }
    if (!link) {
      await google.cancel(s, { meetingId: null, eventId }).catch(() => undefined);
      throw new ProviderError("Google created the event but didn't return a Meet link. Check that Google Meet is enabled for this account, then try again.");
    }
    const conf = (r.data.conferenceData as { conferenceId?: string } | undefined)?.conferenceId ?? null;
    return { meetingId: conf, eventId, joinUrl: link };
  },
  async update(s, ref, m) {
    if (!ref.eventId) throw new ProviderError("This interview has no Google Calendar event to update.");
    const r = await call("google", "update", `${GCAL}/${encodeURIComponent(ref.eventId)}?sendUpdates=none`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${await googleToken(s)}` },
      json: { summary: m.title, description: m.description, start: gTime(m.startsAt, m.timezone), end: gTime(m.endsAt, m.timezone) },
    });
    if (r.status >= 400) fail("google", "move the meeting", r);
  },
  async cancel(s, ref) {
    if (!ref.eventId) return;
    const r = await call("google", "cancel", `${GCAL}/${encodeURIComponent(ref.eventId)}?sendUpdates=none`, { method: "DELETE", headers: { Authorization: `Bearer ${await googleToken(s)}` } });
    if (r.status >= 400 && !isGone(r.status)) fail("google", "cancel the meeting", r);
  },
  async test(s) {
    const token = await googleToken(s);
    const r = await call("google", "test", `${GCAL}?maxResults=1&timeMin=${encodeURIComponent(new Date().toISOString())}`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status >= 400) fail("google", "read the calendar", r);
    const me = await call("google", "userinfo", "https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token}` } });
    return { account: typeof me.data.email === "string" ? me.data.email : "" };
  },
};

/* ------------------------------ Zoom ------------------------------ */
const ZOOM = "https://api.zoom.us/v2";
function zoomToken(s: ProviderSecrets) {
  if (!s.accountId || !s.clientId || !s.clientSecret) throw new ProviderError("Zoom isn't configured. Add the Server-to-Server OAuth credentials in Settings → Meeting providers.", true);
  return cachedToken(`zoom:${s.accountId}:${s.clientId}`, async () => {
    const basic = Buffer.from(`${s.clientId}:${s.clientSecret}`).toString("base64");
    const r = await call("zoom", "token", `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(s.accountId!)}`, { method: "POST", headers: { Authorization: `Basic ${basic}` } });
    if (r.status >= 400) fail("zoom", "issue an access token", { ...r, status: r.status === 400 ? 401 : r.status });
    return { token: String(r.data.access_token), expiresIn: Number(r.data.expires_in) || 3600 };
  });
}
const zoomBody = (m: MeetingSpec) => ({
  topic: m.title.slice(0, 200),
  agenda: m.description.slice(0, 2000),
  type: 2,
  start_time: m.startsAt.toISOString().replace(/\.\d{3}Z$/, "Z"),
  duration: Math.round((m.endsAt.getTime() - m.startsAt.getTime()) / 60000),
  timezone: m.timezone,
});
const zoom: MeetingClient = {
  async create(s, m) {
    const r = await call("zoom", "create", `${ZOOM}/users/${encodeURIComponent(s.hostUser ?? "me")}/meetings`, {
      headers: { Authorization: `Bearer ${await zoomToken(s)}` },
      json: { ...zoomBody(m), settings: { join_before_host: false, waiting_room: true, meeting_authentication: false } },
    });
    if (r.status >= 400) fail("zoom", "create the meeting", r);
    const joinUrl = String(r.data.join_url ?? "");
    if (!joinUrl) throw new ProviderError("Zoom created the meeting but didn't return a join link.");
    return { meetingId: String(r.data.id ?? ""), eventId: null, joinUrl };
  },
  async update(s, ref, m) {
    if (!ref.meetingId) throw new ProviderError("This interview has no Zoom meeting to update.");
    const r = await call("zoom", "update", `${ZOOM}/meetings/${encodeURIComponent(ref.meetingId)}`, { method: "PATCH", headers: { Authorization: `Bearer ${await zoomToken(s)}` }, json: zoomBody(m) });
    if (r.status >= 400) fail("zoom", "move the meeting", r);
  },
  async cancel(s, ref) {
    if (!ref.meetingId) return;
    const r = await call("zoom", "cancel", `${ZOOM}/meetings/${encodeURIComponent(ref.meetingId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${await zoomToken(s)}` } });
    if (r.status >= 400 && !isGone(r.status)) fail("zoom", "cancel the meeting", r);
  },
  async test(s) {
    if (!s.hostUser) throw new ProviderError("Enter the Zoom user who hosts the meetings.");
    const r = await call("zoom", "test", `${ZOOM}/users/${encodeURIComponent(s.hostUser)}`, { headers: { Authorization: `Bearer ${await zoomToken(s)}` } });
    if (r.status >= 400) fail("zoom", "read the host user", r);
    return { account: String(r.data.email ?? s.hostUser) };
  },
};

/* ------------------------------ Microsoft Teams ------------------------------ */
const GRAPH = "https://graph.microsoft.com/v1.0";
function teamsToken(s: ProviderSecrets) {
  if (!s.tenantId || !s.clientId || !s.clientSecret) throw new ProviderError("Microsoft Teams isn't configured. Add the Entra ID app credentials in Settings → Meeting providers.", true);
  return cachedToken(`teams:${s.tenantId}:${s.clientId}`, async () => {
    const r = await call("teams", "token", `https://login.microsoftonline.com/${encodeURIComponent(s.tenantId!)}/oauth2/v2.0/token`, {
      form: { client_id: s.clientId!, client_secret: s.clientSecret!, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" },
    });
    if (r.status >= 400) fail("teams", "issue an access token", { ...r, status: r.status === 400 ? 401 : r.status });
    return { token: String(r.data.access_token), expiresIn: Number(r.data.expires_in) || 3600 };
  });
}
const gUtc = (d: Date) => ({ dateTime: d.toISOString().replace(/Z$/, ""), timeZone: "UTC" });
const eventsUrl = (s: ProviderSecrets) => {
  if (!s.organizer) throw new ProviderError("Enter the organizer mailbox for Teams meetings.");
  return `${GRAPH}/users/${encodeURIComponent(s.organizer)}/events`;
};
const teams: MeetingClient = {
  async create(s, m) {
    const r = await call("teams", "create", eventsUrl(s), {
      headers: { Authorization: `Bearer ${await teamsToken(s)}`, Prefer: 'outlook.timezone="UTC"' },
      json: { subject: m.title, body: { contentType: "text", content: m.description }, start: gUtc(m.startsAt), end: gUtc(m.endsAt), isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness", attendees: [], transactionId: m.requestId },
    });
    if (r.status >= 400) fail("teams", "create the meeting", r);
    const joinUrl = (r.data.onlineMeeting as { joinUrl?: string } | null | undefined)?.joinUrl ?? "";
    const eventId = String(r.data.id ?? "");
    if (!joinUrl) {
      await teams.cancel(s, { meetingId: null, eventId }).catch(() => undefined);
      throw new ProviderError("Microsoft created the event but no Teams link. Check that the organizer mailbox has a Teams licence.");
    }
    return { meetingId: null, eventId, joinUrl };
  },
  async update(s, ref, m) {
    if (!ref.eventId) throw new ProviderError("This interview has no Teams event to update.");
    const r = await call("teams", "update", `${eventsUrl(s)}/${encodeURIComponent(ref.eventId)}`, { method: "PATCH", headers: { Authorization: `Bearer ${await teamsToken(s)}` }, json: { subject: m.title, start: gUtc(m.startsAt), end: gUtc(m.endsAt) } });
    if (r.status >= 400) fail("teams", "move the meeting", r);
  },
  async cancel(s, ref) {
    if (!ref.eventId) return;
    const r = await call("teams", "cancel", `${eventsUrl(s)}/${encodeURIComponent(ref.eventId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${await teamsToken(s)}` } });
    if (r.status >= 400 && !isGone(r.status)) fail("teams", "cancel the meeting", r);
  },
  async test(s) {
    const r = await call("teams", "test", `${eventsUrl(s)}?$top=1&$select=id`, { headers: { Authorization: `Bearer ${await teamsToken(s)}` } });
    if (r.status >= 400) fail("teams", "read the organizer's calendar", r);
    return { account: s.organizer ?? "" };
  },
};

/* ------------------------------ registry (+ test double hook) ------------------------------ */
const real: Record<ProviderId, MeetingClient> = { google, zoom, teams };
let override: Partial<Record<ProviderId, MeetingClient>> | null = null;

/** Replace provider clients in automated tests (refused in production) so no real meetings are created. */
export function setMeetingClientsForTests(clients: Partial<Record<ProviderId, MeetingClient>> | null) {
  if (process.env.NODE_ENV === "production") throw new Error("Test meeting clients are not allowed in production");
  override = clients;
}

/** Under Vitest, real provider calls are refused unless a test double is installed. */
export function meetingClient(p: ProviderId): MeetingClient {
  const c = override?.[p];
  if (c) return c;
  if (process.env.VITEST) throw new ProviderError(`Real ${LABEL[p]} API calls are blocked in automated tests.`);
  return real[p];
}
