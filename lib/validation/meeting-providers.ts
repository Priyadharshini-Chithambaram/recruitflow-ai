import { z } from "zod";
import type { ProviderId } from "./interview";

/** Credential fields per provider. `secret` fields are write-only: they are never returned to the browser. */
export const PROVIDER_FIELDS: Record<ProviderId, { key: string; label: string; secret?: boolean; placeholder?: string; help?: string }[]> = {
  google: [
    { key: "clientId", label: "OAuth client ID", placeholder: "1234567890-abc.apps.googleusercontent.com" },
    { key: "clientSecret", label: "OAuth client secret", secret: true },
  ],
  zoom: [
    { key: "accountId", label: "Account ID" },
    { key: "clientId", label: "Client ID" },
    { key: "clientSecret", label: "Client secret", secret: true },
    { key: "hostUser", label: "Meeting host (Zoom user email)", placeholder: "interviews@company.com", help: "Meetings are created under this Zoom user." },
  ],
  teams: [
    { key: "tenantId", label: "Directory (tenant) ID" },
    { key: "clientId", label: "Application (client) ID" },
    { key: "clientSecret", label: "Client secret", secret: true },
    { key: "organizer", label: "Organizer mailbox", placeholder: "interviews@company.com", help: "Teams meetings are created in this mailbox's calendar." },
  ],
};

const text = (max = 300) => z.string().trim().max(max);
const optionalSecret = z.string().trim().max(2000).optional(); // blank / omitted = keep the stored value
const guid = z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Use the GUID shown in the Azure portal.");
const mailbox = z.string().trim().toLowerCase().email("Enter an email address.").max(254);

export const providerConfigSchemas = {
  google: z
    .object({
      enabled: z.boolean().optional(),
      clientId: text().regex(/\.apps\.googleusercontent\.com$/, "A Google OAuth client ID ends with .apps.googleusercontent.com."),
      clientSecret: optionalSecret,
    })
    .strict(),
  zoom: z
    .object({
      enabled: z.boolean().optional(),
      accountId: text(100).min(5, "Enter the account ID."),
      clientId: text(100).min(5, "Enter the client ID."),
      clientSecret: optionalSecret,
      hostUser: mailbox,
    })
    .strict(),
  teams: z
    .object({
      enabled: z.boolean().optional(),
      tenantId: guid,
      clientId: guid,
      clientSecret: optionalSecret,
      organizer: mailbox,
    })
    .strict(),
} satisfies Record<ProviderId, z.ZodTypeAny>;

export const providerParamSchema = z.enum(["google", "zoom", "teams"]);

export type ProviderStatus = "not_connected" | "connected" | "error";

/** What the browser may see about a provider (no secrets, no tokens). */
export type ProviderConfigDTO = {
  provider: ProviderId;
  label: string;
  enabled: boolean;
  status: ProviderStatus;
  statusMessage: string;
  connectedAccount: string;
  lastCheckedAt: string | null;
  updatedAt: string | null;
  updatedBy: string;
  /** non-secret field values; secret fields only report whether they are stored */
  fields: Record<string, string>;
  secretsSet: Record<string, boolean>;
  /** Google only: the redirect URI to register in the Google Cloud console */
  redirectUri?: string;
  /** true when the credentials are complete enough to connect */
  configured: boolean;
  /** true when meetings will be created automatically (enabled + connected) */
  ready: boolean;
};
