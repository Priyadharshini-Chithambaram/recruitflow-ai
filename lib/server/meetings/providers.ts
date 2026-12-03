import "server-only";
import type { ProviderId } from "@/lib/validation/meeting-providers";

/**
 * REST clients for the three meeting providers. Meetings are created under the company account
 * connected in Meeting Provider Settings; no attendees are added at the provider, so the provider
 * sends no invitations of its own (TalentFlow emails both parties itself).
 */

export type GoogleSecrets = { clientId: string; clientSecret: string; redirectUri: string; refreshToken?: string };
export type ZoomSecrets = { accountId: string; clientId: string; clientSecret: string };
export type TeamsSecrets = { tenantId: string; clientId: string; clientSecret: string; organizer: string };
export type Secrets = Partial<GoogleSecrets & ZoomSecrets & TeamsSecrets>;

export type MeetingSpec = { title: string; description: string; startsAt: Date; endsAt: Date; timezone: string; requestId: string };
export type MeetingIds = { meetingId: string | null; eventId: string | null };
export type CreatedMeeting = { meetingId: string; eventId: string | null; joinUrl: string };

/** A provider call failed. `auth` = the credentials/authorization are the problem (the connection is marked as errored). */
export class ProviderError extends Error {
  constructor(
    message: string,
    public auth = false,
    public notFound = false,
  ) {
    super(message);
  }
}

const TIMEOUT = 15_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(label: string, url: string, init: RequestInit & { json?: unknown; form?: Record<string, string> } = {}): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) (headers.set("Content-Type", "application/json"), (body = JSON.stringify(init.json)));
  if (init.form) (headers.set("Content-Type", "application/x-www-form-urlencoded"), (body = new URLSearchParams(init.form).toString()));
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, body, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new ProviderError(timeout ? `${label} did not respond in time. Try again.` : `Could not reach ${label}. Check the server's internet connection and try again.`);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (res.ok) return { status: res.status, data };
  const err = data.error as { message?: string } | string | undefined;
  const detail = (typeof err === "object" && err?.message) || (data.error_description as string) || (data.reason as string) || (data.message as string) || (typeof err === "string" ? err : "") || res.statusText;
  const auth = res.status === 401 || res.status === 403 || ["invalid_client", "invalid_grant", "unauthorized_client", "invalid_request"].includes(String(typeof err === "string" ? err : ""));
  throw new ProviderError(`${label}: ${detail || `request failed (${res.status})`}`, auth, res.status === 404 || res.status === 410);
}

/* ------------------------------ access tokens ------------------------------ */
const tokens = new Map<string, { token: string; exp: number }>();
async function cachedToken(key: string, fetchToken: () => Promise<{ token: string; expiresIn: number }>) {
  const hit = tokens.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const t = await fetchToken();
  tokens.set(key, { token: t.token, exp: Date.now() + t.expiresIn * 1000 });
  return t.token;
}
export const forgetTokens = (provider: ProviderId) => {
  for (const k of tokens.keys()) if (k.startsWith(`${provider}:`)) tokens.delete(k);
};

/* ------------------------------- Google Meet ------------------------------- */
const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events"];
const GCAL = "https://www.googleapis.com/calendar/v3/calendars/primary";

export function googleAuthUrl(s: GoogleSecrets, state: string) {
  const q = new URLSearchParams({
    client_id: s.clientId,
    redirect_uri: s.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Exchanges the authorization code for a refresh token and returns it with the account's email. */
export async function googleExchangeCode(s: GoogleSecrets, code: string) {
  const { data } = await call("Google", "https://oauth2.googleapis.com/token", { method: "POST", form: { code, client_id: s.clientId, client_secret: s.clientSecret, redirect_uri: s.redirectUri, grant_type: "authorization_code" } });
  const refreshToken = data.refresh_token as string | undefined;
  if (!refreshToken) throw new ProviderError("Google did not return a refresh token. Remove TalentFlow's access at myaccount.google.com/permissions and connect again.", true);
  const scope = String(data.scope ?? "");
  if (!scope.includes("calendar.events")) throw new ProviderError("Calendar access was not granted. Connect again and allow TalentFlow to manage calendar events.", true);
  return { refreshToken, accessToken: data.access_token as string, expiresIn: Number(data.expires_in ?? 3600) };
}

function googleToken(s: Secrets) {
  if (!s.refreshToken) {
    throw new ProviderError("Google Meet is not authorized yet. Click Connect in Meeting Provider Settings.", true);
  }
  return cachedToken(`google:${s.clientId}:${s.refreshToken.slice(-12)}`, async () => {
    try {
      const { data } = await call("Google", "https://oauth2.googleapis.com/token", {
        method: "POST",
        form: {
          client_id: s.clientId!,
          client_secret: s.clientSecret!,
          refresh_token: s.refreshToken!,
          grant_type: "refresh_token",
        },
      });
      const scope = String(data.scope ?? "");
      if (!scope.includes("calendar.events")) {
        throw new ProviderError("Stored Google token lacks calendar.events permission. Disconnect and reconnect Google Meet.", true);
      }
      return { token: data.access_token as string, expiresIn: Number(data.expires_in ?? 3600) };
    } catch (e) {
      if (e instanceof ProviderError && e.auth) {
        throw new ProviderError("Google authorization has expired or was revoked. Reconnect Google Meet in Meeting Provider Settings.", true);
      }
      throw e;
    }
  });
}

type GEvent = { id: string; hangoutLink?: string; conferenceData?: { conferenceId?: string; entryPoints?: { entryPointType: string; uri: string }[]; createRequest?: { status?: { statusCode?: string } } } };
const gJoinUrl = (e: GEvent) => e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null;
const gTimes = (m: MeetingSpec) => ({ start: { dateTime: m.startsAt.toISOString(), timeZone: m.timezone }, end: { dateTime: m.endsAt.toISOString(), timeZone: m.timezone } });

const google = {
  async test(s: Secrets) {
    const token = await googleToken(s);
    const { data } = await call("Google Calendar", `${GCAL}/events?maxResults=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { account: String(data.summary ?? "primary") };
  },
  async create(s: Secrets, m: MeetingSpec): Promise<CreatedMeeting> {
    const token = await googleToken(s);
    const auth = { Authorization: `Bearer ${token}` };
    let { data } = await call("Google Calendar", `${GCAL}/events?conferenceDataVersion=1&sendUpdates=none`, {
      method: "POST",
      headers: auth,
      json: { summary: m.title, description: m.description, ...gTimes(m), conferenceData: { createRequest: { requestId: m.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } }, reminders: { useDefault: true } },
    });
    let ev = data as unknown as GEvent;
    // The Meet room is sometimes still being created when the event comes back.
    for (let i = 0; !gJoinUrl(ev) && ev.conferenceData?.createRequest?.status?.statusCode === "pending" && i < 5; i++) {
      await sleep(1000);
      ({ data } = await call("Google Calendar", `${GCAL}/events/${encodeURIComponent(ev.id)}`, { headers: auth }));
      ev = data as unknown as GEvent;
    }
    const url = gJoinUrl(ev);
    if (!url) {
      await call("Google Calendar", `${GCAL}/events/${encodeURIComponent(ev.id)}?sendUpdates=none`, { method: "DELETE", headers: auth }).catch(() => undefined);
      throw new ProviderError("Google created the calendar event but no Meet link. Check that Google Meet is enabled for the connected account.");
    }
    return { meetingId: ev.conferenceData?.conferenceId ?? ev.id, eventId: ev.id, joinUrl: url };
  },
  async update(s: Secrets, ids: MeetingIds, m: MeetingSpec) {
    if (!ids.eventId) throw new ProviderError("This interview has no Google Calendar event to update.", false, true);
    const token = await googleToken(s);
    const { data } = await call("Google Calendar", `${GCAL}/events/${encodeURIComponent(ids.eventId)}?conferenceDataVersion=1&sendUpdates=none`, { method: "PATCH", headers: { Authorization: `Bearer ${token}` }, json: { summary: m.title, description: m.description, ...gTimes(m) } });
    const ev = data as unknown as GEvent;
    return { joinUrl: gJoinUrl(ev), meetingId: ev.conferenceData?.conferenceId ?? ids.meetingId };
  },
  async cancel(s: Secrets, ids: MeetingIds) {
    if (!ids.eventId) return;
    const token = await googleToken(s);
    await call("Google Calendar", `${GCAL}/events/${encodeURIComponent(ids.eventId)}?sendUpdates=none`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  },
};

/* ---------------------------------- Zoom ---------------------------------- */
const ZOOM = "https://api.zoom.us/v2";
const zoomToken = (s: Secrets) =>
  cachedToken(`zoom:${s.accountId}:${s.clientId}`, async () => {
    const basic = Buffer.from(`${s.clientId}:${s.clientSecret}`).toString("base64");
    try {
      const { data } = await call("Zoom", `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(s.accountId ?? "")}`, { method: "POST", headers: { Authorization: `Basic ${basic}` } });
      return { token: data.access_token as string, expiresIn: Number(data.expires_in ?? 3600) };
    } catch (e) {
      if (e instanceof ProviderError && (e.auth || /invalid/i.test(e.message))) throw new ProviderError(`Zoom rejected the credentials (${e.message.replace(/^Zoom: /, "")}). Check the Account ID, Client ID and Client Secret, and that the app is activated.`, true);
      throw e;
    }
  });
const zoomTime = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
const zoomBody = (m: MeetingSpec) => ({ topic: m.title.slice(0, 200), agenda: m.description.slice(0, 2000), start_time: zoomTime(m.startsAt), duration: Math.round((m.endsAt.getTime() - m.startsAt.getTime()) / 60_000), timezone: m.timezone });

const zoom = {
  async test(s: Secrets) {
    const token = await zoomToken(s);
    const { data } = await call("Zoom", `${ZOOM}/users/me`, { headers: { Authorization: `Bearer ${token}` } });
    return { account: String(data.email ?? data.id ?? "") };
  },
  async create(s: Secrets, m: MeetingSpec): Promise<CreatedMeeting> {
    const token = await zoomToken(s);
    const { data } = await call("Zoom", `${ZOOM}/users/me/meetings`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      json: { ...zoomBody(m), type: 2, settings: { join_before_host: false, waiting_room: true, host_video: true, participant_video: true, approval_type: 2 } },
    });
    if (!data.join_url || !data.id) throw new ProviderError("Zoom did not return a meeting link.");
    return { meetingId: String(data.id), eventId: null, joinUrl: String(data.join_url) };
  },
  async update(s: Secrets, ids: MeetingIds, m: MeetingSpec) {
    if (!ids.meetingId) throw new ProviderError("This interview has no Zoom meeting to update.", false, true);
    const token = await zoomToken(s);
    const auth = { Authorization: `Bearer ${token}` };
    await call("Zoom", `${ZOOM}/meetings/${encodeURIComponent(ids.meetingId)}`, { method: "PATCH", headers: auth, json: zoomBody(m) });
    const { data } = await call("Zoom", `${ZOOM}/meetings/${encodeURIComponent(ids.meetingId)}`, { headers: auth });
    return { joinUrl: (data.join_url as string) ?? null, meetingId: ids.meetingId };
  },
  async cancel(s: Secrets, ids: MeetingIds) {
    if (!ids.meetingId) return;
    const token = await zoomToken(s);
    await call("Zoom", `${ZOOM}/meetings/${encodeURIComponent(ids.meetingId)}?schedule_for_reminder=false`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  },
};

/* ----------------------------- Microsoft Teams ----------------------------- */
const GRAPH = "https://graph.microsoft.com/v1.0";
const teamsToken = (s: Secrets) =>
  cachedToken(`teams:${s.tenantId}:${s.clientId}`, async () => {
    try {
      const { data } = await call("Microsoft", `https://login.microsoftonline.com/${encodeURIComponent(s.tenantId ?? "")}/oauth2/v2.0/token`, {
        method: "POST",
        form: { client_id: s.clientId ?? "", client_secret: s.clientSecret ?? "", scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" },
      });
      return { token: data.access_token as string, expiresIn: Number(data.expires_in ?? 3600) };
    } catch (e) {
      if (e instanceof ProviderError && !/did not respond|Could not reach/.test(e.message)) throw new ProviderError(`Microsoft rejected the credentials. Check the Tenant ID, Client ID and Client Secret (${e.message.replace(/^Microsoft: /, "").split("\r\n")[0]}).`, true);
      throw e;
    }
  });
const userPath = (s: Secrets) => `${GRAPH}/users/${encodeURIComponent(s.organizer ?? "")}`;
const graphTime = (d: Date) => ({ dateTime: d.toISOString().slice(0, 19), timeZone: "UTC" });
type TEvent = { id: string; iCalUId?: string; onlineMeeting?: { joinUrl?: string; conferenceId?: string } | null };
const graphAuthError = (e: unknown) => {
  if (e instanceof ProviderError && e.auth) return new ProviderError(`${e.message} Make sure the app has the Calendars.ReadWrite application permission with admin consent, and that the organizer mailbox exists.`, true);
  return e;
};

const teams = {
  async test(s: Secrets) {
    const token = await teamsToken(s);
    try {
      const { data } = await call("Microsoft Graph", `${userPath(s)}/calendar?$select=id,owner`, { headers: { Authorization: `Bearer ${token}` } });
      return { account: String((data.owner as { address?: string } | undefined)?.address ?? s.organizer ?? "") };
    } catch (e) {
      if (e instanceof ProviderError && e.notFound) throw new ProviderError(`The organizer mailbox ${s.organizer} was not found in this tenant.`, true);
      throw graphAuthError(e);
    }
  },
  async create(s: Secrets, m: MeetingSpec): Promise<CreatedMeeting> {
    const token = await teamsToken(s);
    const auth = { Authorization: `Bearer ${token}` };
    let ev: TEvent;
    try {
      const r = await call("Microsoft Graph", `${userPath(s)}/events`, {
        method: "POST",
        headers: { ...auth, Prefer: `IdType="ImmutableId"`, "Transaction-Id": m.requestId },
        json: { subject: m.title, body: { contentType: "text", content: m.description }, start: graphTime(m.startsAt), end: graphTime(m.endsAt), isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness", allowNewTimeProposals: false, isReminderOn: true },
      });
      ev = r.data as unknown as TEvent;
    } catch (e) {
      throw graphAuthError(e);
    }
    for (let i = 0; !ev.onlineMeeting?.joinUrl && i < 3; i++) {
      await sleep(1000);
      const r = await call("Microsoft Graph", `${userPath(s)}/events/${encodeURIComponent(ev.id)}?$select=id,iCalUId,onlineMeeting`, { headers: { ...auth, Prefer: `IdType="ImmutableId"` } });
      ev = r.data as unknown as TEvent;
    }
    const url = ev.onlineMeeting?.joinUrl;
    if (!url) {
      await call("Microsoft Graph", `${userPath(s)}/events/${encodeURIComponent(ev.id)}`, { method: "DELETE", headers: auth }).catch(() => undefined);
      throw new ProviderError("Microsoft created the calendar event but no Teams link. Check that the organizer has a Teams licence.");
    }
    return { meetingId: ev.onlineMeeting?.conferenceId ?? ev.iCalUId ?? ev.id, eventId: ev.id, joinUrl: url };
  },
  async update(s: Secrets, ids: MeetingIds, m: MeetingSpec) {
    if (!ids.eventId) throw new ProviderError("This interview has no Teams event to update.", false, true);
    const token = await teamsToken(s);
    const { data } = await call("Microsoft Graph", `${userPath(s)}/events/${encodeURIComponent(ids.eventId)}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, Prefer: `IdType="ImmutableId"` },
      json: { subject: m.title, start: graphTime(m.startsAt), end: graphTime(m.endsAt) },
    }).catch((e) => Promise.reject(graphAuthError(e)));
    const ev = data as unknown as TEvent;
    return { joinUrl: ev.onlineMeeting?.joinUrl ?? null, meetingId: ev.onlineMeeting?.conferenceId ?? ids.meetingId };
  },
  async cancel(s: Secrets, ids: MeetingIds) {
    if (!ids.eventId) return;
    const token = await teamsToken(s);
    await call("Microsoft Graph", `${userPath(s)}/events/${encodeURIComponent(ids.eventId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}`, Prefer: `IdType="ImmutableId"` } }).catch((e) => Promise.reject(graphAuthError(e)));
  },
};

export type ProviderClient = {
  test(s: Secrets): Promise<{ account: string }>;
  create(s: Secrets, m: MeetingSpec): Promise<CreatedMeeting>;
  update(s: Secrets, ids: MeetingIds, m: MeetingSpec): Promise<{ joinUrl: string | null; meetingId: string | null }>;
  cancel(s: Secrets, ids: MeetingIds): Promise<void>;
};
export const clients: Record<ProviderId, ProviderClient> = { google, zoom, teams };
