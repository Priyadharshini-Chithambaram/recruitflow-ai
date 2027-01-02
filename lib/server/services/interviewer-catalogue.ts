import "server-only";
import { CATALOGUE_DOMAINS, CATALOGUE_SKILLS, DEPARTMENT_NAMES, departmentDomains, knownDepartment, termKey, uniqueTerms } from "@/lib/departments";
import { prisma } from "../db";

/** Terms ordered by how often they are used (ties alphabetical), spelled as first seen. */
function byUse(lists: string[][]): string[] {
  const count = new Map<string, { term: string; n: number }>();
  for (const l of lists) for (const t of uniqueTerms(l)) {
    const k = termKey(t);
    const c = count.get(k);
    if (c) c.n++;
    else count.set(k, { term: t, n: 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.term.localeCompare(b.term)).map((c) => c.term);
}
const alpha = (xs: string[]) => [...xs].sort((a, b) => a.localeCompare(b));
const without = (xs: string[], taken: string[]) => {
  const t = new Set(taken.map(termKey));
  return xs.filter((x) => !t.has(termKey(x)));
};

/**
 * Skill and domain choices for the interviewer form. Recommendations come from the department
 * catalogue (lib/departments.ts) plus what is already saved in the database for that department
 * (interviewers' skills/domains, jobs' skills), so custom entries are offered again. Every term appears
 * in exactly one group; spelling follows the catalogue, then the first saved spelling.
 */
export async function interviewerCatalogue(departmentName?: string) {
  const [ivs, jobs] = await Promise.all([
    prisma.interviewer.findMany({ select: { department: true, skills: true, domains: true } }),
    prisma.job.findMany({ select: { department: true, skills: true, optionalSkills: true } }),
  ]);
  const dept = knownDepartment(departmentName);
  const inDept = (d: string) => !!dept && knownDepartment(d)?.name === dept.name;

  const allSkills = uniqueTerms([...CATALOGUE_SKILLS, ...ivs.flatMap((i) => i.skills), ...jobs.flatMap((j) => [...j.skills, ...j.optionalSkills])], CATALOGUE_SKILLS);
  const allDomains = uniqueTerms([...CATALOGUE_DOMAINS, ...ivs.flatMap((i) => i.domains)], CATALOGUE_DOMAINS);

  const recommendedSkills = dept
    ? uniqueTerms([...dept.skills, ...dept.optionalSkills, ...byUse([...jobs.filter((j) => inDept(j.department)).flatMap((j) => [j.skills, j.optionalSkills]), ...ivs.filter((i) => inDept(i.department)).map((i) => i.skills)])], allSkills)
    : [];
  const dd = departmentDomains(dept?.name);
  const suggestedDomains = uniqueTerms(dd.suggested, allDomains);
  const relatedDomains = without(uniqueTerms([...dd.related, ...byUse(ivs.filter((i) => inDept(i.department)).map((i) => i.domains))], allDomains), suggestedDomains);

  return {
    department: dept?.name ?? null,
    departments: DEPARTMENT_NAMES,
    skills: { recommended: recommendedSkills, other: alpha(without(allSkills, recommendedSkills)) },
    domains: { suggested: suggestedDomains, related: relatedDomains, other: alpha(without(allDomains, [...suggestedDomains, ...relatedDomains])) },
  };
}

/** Catalogue spelling for saved skills and domains, so "node.js" and "Node.js" never become two entries. */
export async function canonicalExpertise(skills: string[] | undefined, domains: string[] | undefined) {
  const c = await interviewerCatalogue();
  const knownSkills = [...c.skills.other];
  const knownDomains = [...c.domains.other];
  return { skills: skills && uniqueTerms(skills, knownSkills), domains: domains && uniqueTerms(domains, knownDomains) };
}
