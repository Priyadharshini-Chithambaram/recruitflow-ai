"use client";
// Thin fetch wrapper for the app's own API. Errors carry the server's message so toasts can show it.

export class ApiClientError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(url: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: "same-origin",
    cache: "no-store",
    signal: opts.signal,
  });
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/") {
      window.location.href = `/?next=${encodeURIComponent(window.location.pathname)}`;
    }
    const fieldErrors = (data?.details as { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | undefined) ?? undefined;
    const firstField = fieldErrors?.fieldErrors && Object.values(fieldErrors.fieldErrors).flat()[0];
    throw new ApiClientError(res.status, firstField || fieldErrors?.formErrors?.[0] || data?.error || `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
