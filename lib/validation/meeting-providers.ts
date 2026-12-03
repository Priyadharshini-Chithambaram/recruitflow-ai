// Shared (client + server) description of the video-meeting providers HR can connect.
import { z } from "zod";
import type { Platform } from "./interview";

export const PROVIDER_IDS = ["google", "zoom", "teams"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type ProviderStatus = "not_connected" | "connected" | "error";

export const PROVIDER_LABEL: Record<ProviderId, Platform> = { google: "Google Meet", zoom: "Zoom", teams: "Microsoft Teams" };
export const providerIdOf = (p: string): ProviderId | null => (PROVIDER_IDS.find((id) => PROVIDER_LABEL[id] === p) ?? null);

/** Path of the Google OAuth callback; the Redirect URI registered in Google Cloud must point here. */
export const GOOGLE_CALLBACK_PATH = "/api/settings/meeting-providers/google/callback";

export type ProviderField = { key: string; label: string; secret: boolean; placeholder?: string; help?: string };
export const PROVIDER_FIELDS: Record<ProviderId, ProviderField[]> = {
  google: [
    { key: "clientId", label: "Client ID", secret: false, placeholder: "1234-abc.apps.googleusercontent.com" },
    { key: "clientSecret", label: "Client Secret", secret: true },
    { key: "redirectUri", label: "Redirect URI", secret: false, help: "Add this exact URI to the OAuth client's Authorized redirect URIs in Google Cloud." },
  ],
  zoom: [
    { key: "accountId", label: "Account ID", secret: false },
    { key: "clientId", label: "Client ID", secret: false },
    { key: "clientSecret", label: "Client Secret", secret: true },
  ],
  teams: [
    { key: "tenantId", label: "Tenant ID", secret: false, placeholder: "00000000-0000-0000-0000-000000000000" },
    { key: "clientId", label: "Client ID", secret: false, placeholder: "Application (client) ID" },
    { key: "clientSecret", label: "Client Secret", secret: true },
    { key: "organizer", label: "Organizer mailbox", secret: false, placeholder: "recruiting@yourcompany.com", help: "The company Microsoft 365 user the meetings are created under." },
  ],
};

/** Where to find the credentials, shown on the settings page. */
export const PROVIDER_HELP: Record<ProviderId, string> = {
  google: "Google Cloud Console → APIs & Services: enable the Google Calendar API, create an OAuth client (Web application) and add the Redirect URI below. Then click Connect and sign in with the company Google account that should own the meetings.",
  zoom: "Zoom App Marketplace → Develop → Build App → Server-to-Server OAuth. Grant the meeting:write:meeting:admin, meeting:update:meeting:admin, meeting:delete:meeting:admin and user:read:user:admin scopes, activate the app, then copy the Account ID, Client ID and Client Secret.",
  teams: "Microsoft Entra admin center → App registrations: register an app, add the Microsoft Graph application permission Calendars.ReadWrite and grant admin consent, then create a client secret. Meetings are created as Teams calendar events in the organizer mailbox.",
};

const s = (max: number) => z.string().trim().max(max);

/**
 * Saving a configuration. Secret fields left blank keep the stored value, so the page never needs
 * to receive secrets back; non-secret fields are always sent.
 */
export const providerConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    values: z.record(z.string(), s(2000)).default({}),
  })
  .strict();

export type ProviderView = {
  id: ProviderId;
  label: Platform;
  enabled: boolean;
  status: ProviderStatus;
  statusMessage: string;
  connectedAccount: string;
  lastCheckedAt: string | null;
  updatedAt: string | null;
  updatedBy: string;
  /** non-secret field values; secret fields are reported only as set / not set */
  values: Record<string, string>;
  secretsSet: Record<string, boolean>;
  /** every required field has a value */
  configured: boolean;
  oauth: boolean;
  /** Google: a refresh token from the Connect step is stored */
  authorized: boolean;
  /** can be picked when scheduling (enabled + connected) */
  ready: boolean;
};

/** Readiness summary for the scheduling form (no credentials). */
export type ProviderReadiness = { id: ProviderId; label: Platform; enabled: boolean; configured: boolean; status: ProviderStatus; ready: boolean; message: string };

export const notReadyMessage = (label: string) => `${label} is not configured. Please configure and connect ${label} in Meeting Provider Settings before scheduling this interview.`;
export const MEETING_SETTINGS_HREF = "/hr/meeting-providers";
export const isProviderIdLike = (v: string | null | undefined): v is ProviderId => !!v && (PROVIDER_IDS as readonly string[]).includes(v);
