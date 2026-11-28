import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// The key is read from ANTHROPIC_API_KEY (standard) or Claude_API (the name used in this project's .env).
const apiKey = () => process.env.ANTHROPIC_API_KEY || process.env.Claude_API || "";

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

export function aiConfigured(): boolean {
  return apiKey().length > 0;
}

let client: Anthropic | null = null;
export function claude(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: apiKey(), timeout: 120_000, maxRetries: 2 });
  return client;
}
