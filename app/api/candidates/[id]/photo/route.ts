import { NextResponse } from "next/server";
import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { candidatePhoto } from "@/lib/server/services/resume-files";

export const runtime = "nodejs";
type P = { id: string };

/** GET /api/candidates/:id/photo → { url, expiresIn }: short-lived link to the photo captured in the assessment portal. */
export const GET = route<P>(async (_req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  return NextResponse.json(await candidatePhoto(user, id), { headers: { "Cache-Control": "no-store" } });
});
