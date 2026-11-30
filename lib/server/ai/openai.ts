import "server-only";

// OpenAI via the Responses REST API (no SDK dependency).
// Env: OPENAI_API_KEY (required), OPENAI_MODEL (required; e.g. gpt-6.1-terra).
const apiKey = () => process.env.OPENAI_API_KEY || "";

export const OPENAI_MODEL = process.env.OPENAI_MODEL || "";
/**
 * Optional (minimal | low | medium | high). Reasoning tokens are billed as output, so "low" or "minimal" cuts
 * cost for extraction-style work. Sent only when set: models without reasoning reject the parameter.
 */
const REASONING_EFFORT = (process.env.OPENAI_REASONING_EFFORT || "").trim().toLowerCase();

export function openaiConfigured(): boolean {
  return apiKey().length > 0 && OPENAI_MODEL.length > 0;
}

export type OpenAIInput =
  | { type: "input_text"; text: string }
  | { type: "input_file"; filename: string; file_data: string };

export class OpenAIError extends Error {
  constructor(
    public status: number,
    public kind: "auth" | "rate_limit" | "bad_request" | "blocked" | "truncated" | "unavailable" | "network",
    message: string,
  ) {
    super(message);
  }
}

const RETRYABLE = new Set(["rate_limit", "unavailable", "network"]);

type JsonOpts = { system: string; content: OpenAIInput[]; schema: object; schemaName: string; maxOutputTokens?: number; timeoutMs?: number };

/** A Responses API call constrained to a strict JSON schema, retried (2×, backoff) on rate limits, 5xx and network errors. */
export async function openaiJson(opts: JsonOpts) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await openaiJsonOnce(opts);
    } catch (e) {
      if (!(e instanceof OpenAIError) || !RETRYABLE.has(e.kind) || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 3 ** attempt));
    }
  }
}

async function openaiJsonOnce(opts: JsonOpts): Promise<{ text: string; model: string; usage?: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey()}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        instructions: opts.system,
        input: [{ role: "user", content: opts.content }],
        text: { format: { type: "json_schema", name: opts.schemaName, schema: opts.schema, strict: true } },
        max_output_tokens: opts.maxOutputTokens ?? 16_000,
        ...(REASONING_EFFORT && { reasoning: { effort: REASONING_EFFORT } }),
        store: false,
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      cache: "no-store",
    });
  } catch {
    throw new OpenAIError(0, "network", "Couldn't reach the OpenAI API.");
  }
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; code?: string; type?: string } | null;
    status?: string;
    incomplete_details?: { reason?: string } | null;
    output?: { type: string; content?: { type: string; text?: string; refusal?: string }[] }[];
    usage?: Record<string, unknown>;
    model?: string;
  } | null;
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new OpenAIError(res.status, "auth", msg);
    if (res.status === 429) throw new OpenAIError(429, "rate_limit", msg);
    if (res.status === 400 || res.status === 404 || res.status === 422) throw new OpenAIError(res.status, "bad_request", msg);
    throw new OpenAIError(res.status, "unavailable", msg);
  }
  if (body?.status === "incomplete") {
    const reason = body.incomplete_details?.reason;
    if (reason === "max_output_tokens") throw new OpenAIError(200, "truncated", "Output truncated.");
    throw new OpenAIError(200, "blocked", `Incomplete: ${reason ?? "unknown"}`);
  }
  if (body?.status === "failed") throw new OpenAIError(200, "unavailable", body.error?.message ?? "The response failed.");
  const parts = (body?.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
  const refusal = parts.find((p) => p.type === "refusal");
  if (refusal) throw new OpenAIError(200, "blocked", `Refused: ${refusal.refusal ?? ""}`);
  const text = parts.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join("");
  if (!text) throw new OpenAIError(200, "unavailable", "No output returned.");
  return { text, model: body?.model ?? OPENAI_MODEL, usage: body?.usage };
}
