"use client";

import { useRef, useState } from "react";
import { Download, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { candidateActions } from "@/lib/mock/store";

/** Fetches a short-lived signed link for the candidate's original resume and starts the download. */
export function ResumeDownloadButton({ candidateId, fileStored }: { candidateId: string; fileStored?: boolean }) {
  const [busy, setBusy] = useState(false);
  if (!fileStored) return null;
  const download = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/resume`, { credentials: "same-origin", cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.url !== "string") throw new Error(body?.error ?? `Download failed (${res.status})`);
      // The link is signed for a few minutes and served as an attachment, so it downloads instead of navigating away.
      const a = document.createElement("a");
      a.href = body.url;
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="outline" onClick={download} disabled={busy} data-testid="resume-download">
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} Download original
    </Button>
  );
}

/** HR: attach the original file, or replace the stored one (PDF/DOCX, ≤ 5 MB). The old file is deleted. */
export function ResumeReplaceButton({ candidateId, fileStored }: { candidateId: string; fileStored?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast.error("File exceeds the 5 MB limit.");
    setBusy(true);
    const r = await candidateActions.replaceResume(candidateId, file);
    setBusy(false);
    if (input.current) input.current.value = "";
    if (r.ok) toast.success(fileStored ? `Resume file replaced (${r.value.fileName}).` : `Resume file attached (${r.value.fileName}).`);
    else toast.error(r.error);
  };
  return (
    <>
      <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" data-testid="resume-replace-input" onChange={(e) => onPick(e.target.files?.[0])} />
      <Button size="sm" variant="ghost" onClick={() => input.current?.click()} disabled={busy} data-testid="resume-replace">
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} {fileStored ? "Replace file" : "Attach file"}
      </Button>
    </>
  );
}
