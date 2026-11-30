import "server-only";
import mammoth from "mammoth";
import { normalizeEmail, normalizePhone } from "@/lib/validation/candidate";
import { prisma } from "../db";
import { ApiError } from "../errors";
import { log } from "../logger";
import { pdfText } from "../pdf-text";
import { resumeKey } from "../storage";
import type { SessionUser } from "../session";
import { detectResumeKind } from "./resume-extract";
import { findDuplicates, type DuplicateMatch } from "./candidates";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// a run of digits with common separators; filtered to 10–13 digits below
const PHONE_RE = /(?:\+|\b)\d[\d\s().-]{8,20}\d\b/g;

/** Emails and phone numbers (normalised to their last 10 digits) found in plain text. */
export function contactsFromText(text: string): { emails: string[]; phones: string[] } {
  const found = (text.match(EMAIL_RE) ?? []).map((e) => e.replace(/^mailto:/i, ""));
  // Fallback for PDFs that place glyphs individually (stray spaces inside the address): remove the
  // whitespace around each "@" and match against common domain endings. A wrong guess can only miss
  // a match; it never blocks a different person.
  for (const m of text.matchAll(/@/g)) {
    const win = text.slice(Math.max(0, m.index! - 40), m.index! + 50).replace(/\s+/g, "");
    const e = win.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*?\.(?:com|in|co\.in|org|net|edu|ac\.in|io|ai|me|info|biz|us|uk|co)(?![a-z])/i)?.[0];
    if (e) found.push(e);
  }
  const emails = [...new Set(found.map(normalizeEmail))];
  const phones = [
    ...new Set(
      (text.match(PHONE_RE) ?? [])
        .filter((p) => {
          const d = p.replace(/\D/g, "");
          return d.length >= 10 && d.length <= 13 && !/^(19|20)\d{2}\D+(19|20)\d{2}$/.test(p.trim()); // not a "2019 - 2023" range
        })
        .map(normalizePhone),
    ),
  ];
  return { emails: emails.slice(0, 5), phones: phones.slice(0, 5) };
}

/** Plain text of a PDF / DOCX resume without any AI ("" if it has no readable text layer). */
export async function resumePlainText(buf: Buffer, kind: "pdf" | "docx"): Promise<string> {
  if (kind === "docx") return (await mammoth.extractRawText({ buffer: buf }).catch(() => ({ value: "" }))).value;
  return pdfText(buf);
}

export type Precheck = { emails: string[]; phones: string[]; textFound: boolean; duplicates: DuplicateMatch[] };

/**
 * Runs BEFORE the AI extraction: reads the resume text, pulls every email / phone number and checks
 * them (and the identical file) against existing candidates. Throws 409 with the matches when the
 * upload must stop; `allowPhoneMatch` lets HR continue after confirming a phone-only match is a
 * different person (email and identical-file matches always stop).
 */
export async function precheckResume(user: SessionUser, buf: Buffer, fileName: string, opts: { allowPhoneMatch?: boolean } = {}): Promise<Precheck> {
  const kind = detectResumeKind(buf, fileName);
  const text = await resumePlainText(buf, kind);
  const { emails, phones } = contactsFromText(text);

  // identical file previously uploaded by this HR user (storage keys are derived from the file hash)
  let sameFile: { id: string; name: string } | null = null;
  try {
    sameFile = await prisma.candidate.findFirst({ where: { resumeFileKey: resumeKey(user.id, buf, kind) }, select: { id: true, name: true } });
  } catch {
    /* storage not configured → no key to compare */
  }

  const lookups = [...emails.map((email) => ({ email })), ...phones.map((phone) => ({ phone }))];
  const found = (await Promise.all(lookups.map((l) => findDuplicates(prisma, l)))).flat().filter((d) => d.matchType !== "similar_name");
  if (sameFile) {
    // the same file is always the same person: report that candidate as a blocking match
    const c = await prisma.candidate.findUniqueOrThrow({ where: { id: sameFile.id }, select: { email: true } });
    const match = (await findDuplicates(prisma, { email: c.email })).find((x) => x.candidateId === sameFile!.id);
    if (match) found.unshift({ ...match, matchType: "exact_email", similarity: 1, blocking: "always" });
  }
  // strongest match per candidate
  const byId = new Map<string, DuplicateMatch>();
  for (const d of found) {
    const cur = byId.get(d.candidateId);
    if (!cur || d.similarity > cur.similarity) byId.set(d.candidateId, d);
  }
  const duplicates = [...byId.values()].sort((a, b) => b.similarity - a.similarity);
  log.info("resume_precheck", { kind, textChars: text.length, emails: emails.length, phones: phones.length, duplicates: duplicates.length, sameFile: Boolean(sameFile) });

  const blocking = duplicates.filter((d) => d.blocking === "always" || (d.blocking === "unless_confirmed" && !opts.allowPhoneMatch));
  if (blocking.length) {
    const d = blocking[0];
    const why = sameFile?.id === d.candidateId ? "this exact resume file" : d.matchType === "exact_email" ? "the email address in this resume" : "the mobile number in this resume";
    throw new ApiError(409, `Duplicate resume: ${d.name} (${d.candidateId}) already exists with ${why}. It was not sent for AI extraction.`, { duplicates: blocking, precheck: true });
  }
  return { emails, phones, textFound: text.trim().length > 30, duplicates };
}
