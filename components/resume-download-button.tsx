"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, Eye, GripVertical, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { candidateActions } from "@/lib/mock/store";
import { cn } from "@/lib/utils";

type Preview = { kind: "pdf"; url: string; fileName: string } | { kind: "docx"; html: string; fileName: string };

// Styles for the converted Word document; the iframe is sandboxed, so this page can't run scripts.
const DOCX_STYLE = `<style>body{font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2937;background:#fff;max-width:760px;margin:0 auto;padding:32px 28px}h1,h2,h3{line-height:1.3;margin:1.2em 0 .4em}p{margin:.4em 0}ul,ol{padding-left:1.4em}table{border-collapse:collapse}td,th{border:1px solid #e5e7eb;padding:4px 8px}img{max-width:100%}a{color:#2563eb}</style>`;

const WIDTH_KEY = "tf-resume-panel-width";
const MIN_W = 420;
const WIDE = "(min-width: 768px)";
const clampW = (w: number) => Math.round(Math.max(MIN_W, Math.min(w, window.innerWidth - 48)));
const readWidth = () => {
  try {
    const v = Number(window.localStorage.getItem(WIDTH_KEY));
    if (v) return clampW(v);
  } catch {
    /* storage unavailable */
  }
  return clampW(768); // the panel's original width (max-w-3xl)
};

/**
 * "View resume": the original file in a slide-over panel on the right. The page behind is dimmed and
 * can't be used while it is open (X, Esc or a click on the dimmed area closes it). Drag the panel's
 * left edge to make it wider or narrower; the width is remembered per browser. PDF uses the browser's
 * viewer; DOCX is converted to HTML on the server and shown in a sandboxed frame.
 */
export function ResumeViewButton({ candidateId, fileStored, size = "sm", variant = "outline" }: { candidateId: string; fileStored?: boolean; size?: "sm" | "default"; variant?: "outline" | "default" }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [width, setWidth] = useState(0);
  const [wide, setWide] = useState(true);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia(WIDE);
    const apply = () => setWide(mq.matches);
    const onResize = () => setWidth((w) => clampW(w));
    apply();
    mq.addEventListener("change", apply);
    window.addEventListener("resize", onResize);
    return () => {
      mq.removeEventListener("change", apply);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  if (!fileStored) return null;

  const load = async () => {
    setLoading(true);
    setError(null);
    setPreview(null);
    try {
      const res = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/resume?view=1`, { credentials: "same-origin", cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.kind) throw new Error(body?.error ?? `Couldn't load the resume (${res.status})`);
      setPreview(body as Preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the resume");
    } finally {
      setLoading(false);
    }
  };

  const show = () => {
    setWidth(readWidth());
    setOpen(true);
    void load();
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) setWidth(clampW(window.innerWidth - e.clientX));
  };
  const endDrag = () => {
    if (!dragging) return;
    setDragging(false);
    try {
      window.localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <>
      <Button size={size} variant={variant} onClick={show} data-testid="resume-view">
        <Eye className={size === "sm" ? "size-3.5" : "size-4"} /> View resume
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-none" style={wide && width ? { width } : undefined} data-testid="resume-panel">
          {wide && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Drag to resize the resume panel"
              title="Drag to resize"
              onPointerDown={startDrag}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="group absolute inset-y-0 left-0 z-10 flex w-3 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center"
            >
              <div className={cn("h-full w-px bg-border transition-colors group-hover:bg-primary", dragging && "bg-primary")} />
              <div className={cn("absolute grid h-10 w-2.5 place-items-center rounded-full border bg-background shadow-sm group-hover:border-primary", dragging && "border-primary")}>
                <GripVertical className="size-3 text-muted-foreground" />
              </div>
            </div>
          )}
          <SheetHeader className="border-b px-5 py-4 pr-12">
            <SheetTitle className="truncate">{preview?.fileName ?? "Resume"}</SheetTitle>
            <SheetDescription className="flex items-center justify-between gap-2">
              <span>Original file uploaded for this candidate.</span>
              <ResumeDownloadButton candidateId={candidateId} fileStored />
            </SheetDescription>
          </SheetHeader>
          {/* While dragging, the PDF frame would swallow the pointer; this keeps the drag smooth. */}
          {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
          <div className="min-h-0 flex-1 bg-muted/40">
            {loading && (
              <div className="grid h-full place-items-center text-muted-foreground">
                <Loader2 className="size-6 animate-spin" />
              </div>
            )}
            {error && (
              <div className="grid h-full place-items-center p-6 text-center text-sm">
                <div>
                  <AlertTriangle className="mx-auto mb-2 size-6 text-warning" />
                  <p>{error}</p>
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => void load()}>
                    Try again
                  </Button>
                </div>
              </div>
            )}
            {preview?.kind === "pdf" && <iframe title="Resume preview" src={preview.url} className="h-full w-full border-0" />}
            {preview?.kind === "docx" && <iframe title="Resume preview" sandbox="" srcDoc={`<!doctype html><meta charset="utf-8">${DOCX_STYLE}${preview.html}`} className="h-full w-full border-0 bg-white" />}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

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
