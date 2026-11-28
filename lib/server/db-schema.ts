// Prisma applies the `?schema=` URL parameter to model queries only. Raw SQL runs on the
// connection's default search_path (usually `public`), so every raw statement must qualify its
// tables with this schema — otherwise a non-default schema (e.g. the isolated `e2e` test schema)
// would silently read or write `public`.
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function dbSchema(url = process.env.DATABASE_URL): string {
  if (!url) return "public";
  let s = "public";
  try {
    s = new URL(url).searchParams.get("schema") || "public";
  } catch {
    return "public";
  }
  if (!IDENT.test(s)) throw new Error(`Invalid database schema name: ${s}`);
  return s;
}

/** Quoted, schema-qualified identifier for raw SQL: qualified("Candidate") → "e2e"."Candidate" */
export function qualified(name: string, url?: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid identifier: ${name}`);
  return `"${dbSchema(url)}"."${name}"`;
}
