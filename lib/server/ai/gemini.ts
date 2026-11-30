import "server-only";

// Google Gemini via the Generative Language REST API (no SDK dependency).
// Key: GEMINI_API_KEY, GOOGLE_API_KEY or GOOGLE_API (the name used in this project's .env).
const apiKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_API || "";

export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";

export function geminiConfigured(): boolean {
  return apiKey().length > 0;
}

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export class GeminiError extends Error {
  constructor(
    public status: number,
    public kind: "auth" | "rate_limit" | "bad_request" | "blocked" | "truncated" | "unavailable" | "network",
    message: string,
  ) {
    super(message);
  }
}

const RETRYABLE = new Set(["rate_limit", "unavailable", "network"]);

/** generateContent constrained to a JSON schema, retried (2×, backoff) on rate limits, 5xx and network errors. */
export async function geminiJson(opts: { system: string; parts: GeminiPart[]; schema: object; timeoutMs?: number; temperature?: number }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await geminiJsonOnce(opts);
    } catch (e) {
      if (!(e instanceof GeminiError) || !RETRYABLE.has(e.kind) || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 3 ** attempt));
    }
  }
}

async function geminiJsonOnce(opts: { system: string; parts: GeminiPart[]; schema: object; timeoutMs?: number; temperature?: number }): Promise<{ text: string; model: string; usage?: Record<string, unknown> }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey(), "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: [{ role: "user", parts: opts.parts }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: opts.schema, temperature: opts.temperature ?? 0 },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      cache: "no-store",
    });
  } catch {
    throw new GeminiError(0, "network", "Couldn't reach the Gemini API.");
  }
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; status?: string };
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: Record<string, unknown>;
    modelVersion?: string;
  } | null;
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403 || body?.error?.status === "PERMISSION_DENIED" || /API key/i.test(msg)) throw new GeminiError(res.status, "auth", msg);
    if (res.status === 429) throw new GeminiError(429, "rate_limit", msg);
    if (res.status === 400) throw new GeminiError(400, "bad_request", msg);
    throw new GeminiError(res.status, "unavailable", msg);
  }
  if (body?.promptFeedback?.blockReason) throw new GeminiError(200, "blocked", `Blocked: ${body.promptFeedback.blockReason}`);
  const cand = body?.candidates?.[0];
  if (!cand) throw new GeminiError(200, "unavailable", "No candidates returned.");
  if (cand.finishReason === "MAX_TOKENS") throw new GeminiError(200, "truncated", "Output truncated.");
  if (cand.finishReason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(cand.finishReason)) throw new GeminiError(200, "blocked", `Stopped: ${cand.finishReason}`);
  const text = (cand.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  return { text, model: body?.modelVersion ?? GEMINI_MODEL, usage: body?.usageMetadata };
}
