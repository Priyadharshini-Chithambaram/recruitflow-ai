-- Normalise phone to its last 10 digits and LinkedIn to "linkedin.com/in/<handle>" (lower-case)
-- so duplicate detection works for existing rows. Mirrors normalizePhone/normalizeLinkedin in lib/validation/candidate.ts.
UPDATE "Candidate" SET "phoneNorm" = right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10);
UPDATE "Candidate" SET "linkedinNorm" = lower(substring(linkedin from '(?i)linkedin\.com/in/([A-Za-z0-9_-]+)'))
  WHERE linkedin IS NOT NULL;
UPDATE "Candidate" SET "linkedinNorm" = 'linkedin.com/in/' || "linkedinNorm" WHERE "linkedinNorm" IS NOT NULL;
