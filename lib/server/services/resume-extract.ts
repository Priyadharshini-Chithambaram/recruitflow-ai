import "server-only";
import { randomUUID } from "node:crypto";
import mammoth from "mammoth";
import { ExtractedResumeSchema, type ExtractedResume } from "@/lib/smart-resume/types";
import { OpenAIError, openaiConfigured, openaiJson, type OpenAIInput } from "../ai/openai";
import { ApiError } from "../errors";
import { log } from "../logger";
import { pdfText } from "../pdf-text";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export type AiProvider = "openai";

type Kind = "pdf" | "docx";

/** Identify the file by its content (magic bytes), not by the name or the browser's MIME type. */
export function detectResumeKind(buf: Buffer, fileName: string): Kind {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  if (isZip && /\.docx$/i.test(fileName)) return "docx";
  const isOle = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
  if (isOle) throw new ApiError(415, "Old .doc files aren't supported. Save the resume as PDF or .docx and upload it again.");
  throw new ApiError(415, "Unsupported file. Upload a PDF or Word (.docx) resume.");
}

// Strict JSON schema for structured outputs: every property required, no extra keys.
const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const CONF_FIELDS = ["fullName", "email", "phone", "location", "currentTitle", "experienceYears", "summary", "skills", "workHistory", "education", "certifications", "projects"] as const;

export const RESUME_JSON_SCHEMA = obj({
  fullName: str,
  email: str,
  phone: str,
  location: str,
  currentTitle: str,
  experienceYears: { type: "number" },
  summary: str,
  skills: strArr,
  workHistory: { type: "array", items: obj({ company: str, role: str, duration: str, location: str, highlights: strArr }) },
  education: { type: "array", items: obj({ degree: str, institution: str, year: str, grade: str }) },
  certifications: { type: "array", items: obj({ name: str, issuer: str, year: str }) },
  projects: { type: "array", items: obj({ title: str, description: str, technologies: strArr, link: str }) },
  linkedin: str,
  portfolio: str,
  confidence: obj(Object.fromEntries(CONF_FIELDS.map((f) => [f, { type: "number" }]))),
  flags: strArr,
});

// Kept short on purpose (it is sent with every resume) and caps the free-text fields, which are most of
// the output tokens. The JSON schema already carries the field names, so they aren't re-described here.
const SYSTEM = `Extract the resume into the JSON schema. Use only what it states; never guess. Missing: "" / 0 / [].
- experienceYears: total professional years from job dates (overlaps once; internships only if no other work). No dates: 0 + flag.
- skills: short canonical names ("React", "Node.js"), no duplicates.
- workHistory: newest first; duration as written ("Jan 2021 – Present"); location only if on that entry; highlights: max 3 per role, max 20 words each.
- summary: max 40 words. projects: max 4, description max 25 words. education/certifications: as listed.
- linkedin/portfolio: full URLs.
- confidence: 0-1 per field for how clearly stated (0.1 if absent).
- flags: max 3 short notes on missing/unclear info.`;

/** The model doesn't know today's date; "Present" must be measured against the real one. */
const prompt = () => `Today: ${new Date().toISOString().slice(0, 10)} ("Present" = today).`;

/** ~3k tokens. A resume's useful text is far shorter; anything beyond this is usually repeated footers or junk. */
const MAX_TEXT_CHARS = 12_000;

/** Collapse the whitespace that PDF/DOCX extraction leaves behind (each space and blank line is a token). */
export function compactText(t: string): string {
  return t
    .replace(/\u0000/g, "")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

/** True when extracted PDF text is real prose, not an empty or garbled layer (scans, unmapped fonts). */
export function isUsableText(t: string): boolean {
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  const words = t.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length;
  return letters >= 300 && words >= 60 && letters / Math.max(1, t.replace(/\s/g, "").length) >= 0.6;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Mar 2022", "03/2022", "2022", "Present" → months since year 0; null if unparseable. */
function parseMonth(t: string, end: boolean, now: Date): number | null {
  const s = t.trim().toLowerCase();
  if (/^(present|current|now|till date|to date|ongoing)$/.test(s)) return now.getUTCFullYear() * 12 + now.getUTCMonth();
  let m = s.match(/^([a-z]{3})[a-z]*\.?,?\s*'?(\d{4}|\d{2})$/);
  if (m && MONTHS.includes(m[1])) return (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) * 12 + MONTHS.indexOf(m[1]);
  m = s.match(/^(\d{1,2})[/.](\d{4})$/);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return Number(m[2]) * 12 + Number(m[1]) - 1;
  m = s.match(/^(\d{4})$/);
  if (m) return Number(m[1]) * 12 + (end ? 11 : 0);
  return null;
}

/**
 * Total experience in years (one decimal, rounded down) from employment durations, overlapping roles
 * counted once. Returns null unless every duration parses, so the caller can fall back to the model.
 */
export function experienceFromDurations(durations: string[], now = new Date()): number | null {
  if (!durations.length) return null;
  const ranges: [number, number][] = [];
  for (const d of durations) {
    const parts = d.split(/\s+(?:to|until)\s+|\s*[–—-]\s*/i).filter(Boolean);
    if (parts.length !== 2) return null;
    const a = parseMonth(parts[0], false, now);
    const b = parseMonth(parts[1], true, now);
    if (a === null || b === null || b < a) return null;
    ranges.push([a, b + 1]); // end month is inclusive
  }
  ranges.sort((x, y) => x[0] - y[0]);
  let months = 0;
  let [cs, ce] = ranges[0];
  for (const [s0, e0] of ranges.slice(1)) {
    if (s0 <= ce) ce = Math.max(ce, e0);
    else {
      months += ce - cs;
      [cs, ce] = [s0, e0];
    }
  }
  months += ce - cs;
  return Math.floor((months / 12) * 10) / 10;
}

type Raw = {
  fullName: string; email: string; phone: string; location: string; currentTitle: string; experienceYears: number; summary: string; skills: string[];
  workHistory: { company: string; role: string; duration: string; location: string; highlights: string[] }[];
  education: { degree: string; institution: string; year: string; grade: string }[];
  certifications: { name: string; issuer: string; year: string }[];
  projects: { title: string; description: string; technologies: string[]; link: string }[];
  linkedin: string; portfolio: string; confidence: Record<string, number>; flags: string[];
};

const NOT_STATED = "Not stated";
const orNA = (s: string) => (s.trim() ? s.trim() : NOT_STATED);

function toExtracted(r: Raw): ExtractedResume {
  return ExtractedResumeSchema.parse({
    fullName: r.fullName.trim(),
    email: r.email.trim().toLowerCase(),
    phone: r.phone.trim(),
    location: r.location.trim(),
    currentTitle: r.currentTitle.trim(),
    // Computed from the dates when they all parse (deterministic, real current date); otherwise the model's figure.
    experienceYears: Math.max(0, Math.min(60, experienceFromDurations(r.workHistory.filter((w) => w.company.trim() || w.role.trim()).map((w) => w.duration)) ?? Math.round(r.experienceYears * 10) / 10)),
    summary: r.summary.trim(),
    skills: [...new Set(r.skills.map((s) => s.trim()).filter(Boolean))],
    // Entries the model returned without a company/degree/name are dropped; other missing parts are marked explicitly.
    workHistory: r.workHistory.filter((w) => w.company.trim() || w.role.trim()).map((w) => ({ id: randomUUID(), company: orNA(w.company), role: orNA(w.role), duration: orNA(w.duration), location: w.location.trim() || undefined, highlights: w.highlights.filter(Boolean) })),
    education: r.education.filter((e) => e.degree.trim() || e.institution.trim()).map((e) => ({ id: randomUUID(), degree: orNA(e.degree), institution: orNA(e.institution), year: orNA(e.year), grade: e.grade.trim() || undefined })),
    certifications: r.certifications.filter((c) => c.name.trim()).map((c) => ({ id: randomUUID(), name: c.name.trim(), issuer: orNA(c.issuer), year: c.year.trim() || undefined })),
    projects: r.projects.filter((p) => p.title.trim()).map((p) => ({ id: randomUUID(), title: p.title.trim(), description: orNA(p.description), technologies: p.technologies.filter(Boolean), link: p.link.trim() || undefined })),
    linkedin: r.linkedin.trim(),
    portfolio: r.portfolio.trim(),
    confidenceScores: Object.fromEntries(Object.entries(r.confidence).map(([k, v]) => [k, Math.max(0, Math.min(1, Number(v) || 0))])),
    flags: r.flags.filter(Boolean),
  });
}

/** Extract structured resume data with OpenAI. Throws ApiError with an honest message on any failure. */
export async function extractResume(buf: Buffer, fileName: string): Promise<{ data: ExtractedResume; model: string; provider: AiProvider }> {
  const provider: AiProvider = "openai";
  if (!openaiConfigured()) throw new ApiError(503, "AI extraction isn't configured: set OPENAI_API_KEY and OPENAI_MODEL on the server.");
  if (buf.length === 0) throw new ApiError(400, "The file is empty.");
  if (buf.length > MAX_RESUME_BYTES) throw new ApiError(413, "File exceeds the 5 MB limit.");
  const kind = detectResumeKind(buf, fileName);

  // Send plain text whenever we can read it: a PDF sent as a file is billed as its text PLUS an image of
  // every page, which is several times the tokens. Only image-only or unreadable PDFs go as a file.
  let resumeText = "";
  if (kind === "docx") {
    const { value } = await mammoth.extractRawText({ buffer: buf }).catch(() => {
      throw new ApiError(422, "The Word file couldn't be read. It may be corrupted or password-protected.");
    });
    resumeText = compactText(value);
    if (resumeText.length < 30) throw new ApiError(422, "No readable text was found in the Word file.");
  } else {
    const t = compactText(pdfText(buf));
    if (isUsableText(t)) resumeText = t;
  }
  const input = resumeText ? "text" : "pdf-file";

  const { text, model, usage } = await callOpenAI(buf, resumeText);
  let raw: Raw;
  try {
    raw = JSON.parse(text) as Raw;
  } catch {
    log.error("ai_unparseable_output", { provider });
    throw new ApiError(502, "The AI response couldn't be read. Try again.");
  }
  let data: ExtractedResume;
  try {
    data = toExtracted(normalizeRaw(raw));
  } catch {
    log.error("ai_output_failed_validation", { provider });
    throw new ApiError(502, "The AI response didn't match the expected resume format. Try again.");
  }
  if (!data.fullName && !data.email && data.skills.length === 0) {
    throw new ApiError(422, "No resume details could be found in this document. It may be an image-only scan with unreadable text.");
  }
  log.info("resume_extracted", { provider, kind, input, chars: resumeText.length, bytes: buf.length, model, usage });
  return { data, model, provider };
}

/** Fill any field a provider omitted with its empty value, so validation reports only real problems. */
function normalizeRaw(r: Partial<Raw>): Raw {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  return {
    fullName: s(r.fullName), email: s(r.email), phone: s(r.phone), location: s(r.location), currentTitle: s(r.currentTitle),
    experienceYears: typeof r.experienceYears === "number" ? r.experienceYears : Number(r.experienceYears) || 0,
    summary: s(r.summary), skills: arr<string>(r.skills).map(s),
    workHistory: arr<Raw["workHistory"][number]>(r.workHistory).map((w) => ({ company: s(w?.company), role: s(w?.role), duration: s(w?.duration), location: s(w?.location), highlights: arr<string>(w?.highlights).map(s) })),
    education: arr<Raw["education"][number]>(r.education).map((e) => ({ degree: s(e?.degree), institution: s(e?.institution), year: s(e?.year), grade: s(e?.grade) })),
    certifications: arr<Raw["certifications"][number]>(r.certifications).map((c) => ({ name: s(c?.name), issuer: s(c?.issuer), year: s(c?.year) })),
    projects: arr<Raw["projects"][number]>(r.projects).map((p) => ({ title: s(p?.title), description: s(p?.description), technologies: arr<string>(p?.technologies).map(s), link: s(p?.link) })),
    linkedin: s(r.linkedin), portfolio: s(r.portfolio),
    confidence: r.confidence && typeof r.confidence === "object" ? r.confidence : {},
    flags: arr<string>(r.flags).map(s),
  };
}

/** `resumeText` set: text only (cheap). Empty: the PDF itself, for scans the text layer can't cover. */
async function callOpenAI(buf: Buffer, resumeText: string) {
  const content: OpenAIInput[] = resumeText
    ? [{ type: "input_text", text: `${prompt()}\n<resume>\n${resumeText}\n</resume>` }]
    : [{ type: "input_file", filename: "resume.pdf", file_data: `data:application/pdf;base64,${buf.toString("base64")}` }, { type: "input_text", text: prompt() }];
  try {
    return await openaiJson({ system: SYSTEM, content, schema: RESUME_JSON_SCHEMA, schemaName: "resume", maxOutputTokens: 8_000 });
  } catch (e) {
    if (!(e instanceof OpenAIError)) throw e;
    log.error("openai_error", { kind: e.kind, status: e.status, message: e.message.slice(0, 300) });
    switch (e.kind) {
      case "auth": throw new ApiError(503, "The AI service rejected the API key. Check OPENAI_API_KEY.");
      case "rate_limit": throw new ApiError(429, "The AI service is rate-limiting requests. Try again in a minute.");
      case "bad_request": throw new ApiError(422, "The AI service couldn't process this file. Try a different PDF/DOCX or enter the details manually.");
      case "blocked": throw new ApiError(422, "The AI service declined to process this document. Enter the details manually.");
      case "truncated": throw new ApiError(422, "The resume is too long to extract in one pass. Enter the details manually.");
      case "network": throw new ApiError(502, "Couldn't reach the AI service. Check the server's internet connection.");
      default: throw new ApiError(502, "The AI service is unavailable right now. Try again shortly.");
    }
  }
}
