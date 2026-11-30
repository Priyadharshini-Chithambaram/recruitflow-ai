"use client";

import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { Initials } from "@/components/ui-kit";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * The photo the candidate captured in the assessment portal, loaded through a short-lived signed link.
 * Falls back to initials when there is no photo (or it can't be loaded). Click to enlarge.
 */
export function CandidatePhoto({ candidateId, name, capturedAt, className }: { candidateId: string; name: string; capturedAt?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setUrl(null);
    if (!capturedAt) return;
    let live = true;
    void (async () => {
      try {
        const res = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/photo`, { credentials: "same-origin", cache: "no-store" });
        const body = await res.json().catch(() => null);
        if (live && res.ok && typeof body?.url === "string") setUrl(body.url);
      } catch {
        /* keep the initials */
      }
    })();
    return () => {
      live = false;
    };
  }, [candidateId, capturedAt]);

  if (!url) return <Initials name={name} className={className} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Photo captured in the assessment portal · ${capturedAt}`}
        className={cn("relative shrink-0 overflow-hidden rounded-full ring-2 ring-primary/20 transition hover:ring-primary/50 focus:outline-none focus-visible:ring-primary", className)}
        data-testid="candidate-photo"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL; next/image would proxy and cache it */}
        <img src={url} alt={`Photo of ${name}`} className="size-full object-cover" onError={() => setUrl(null)} />
        <span className="absolute bottom-0 right-0 grid size-5 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground">
          <Camera className="size-2.5" />
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription>Captured in the assessment portal · {capturedAt}</DialogDescription>
          </DialogHeader>
          {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
          <img src={url} alt={`Photo of ${name}`} className="w-full rounded-lg border object-cover" />
        </DialogContent>
      </Dialog>
    </>
  );
}
