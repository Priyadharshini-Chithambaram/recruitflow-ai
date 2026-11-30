/**
 * Name shown to candidates (email, portal). Auto-generated assessments are numbered per job for HR
 * ("Senior Full Stack Developer Assessment #3"); candidates see it without the number.
 */
export const candidateFacingName = (name: string) => name.replace(/\s*#\d+\s*$/, "").trim() || name;
