"use client";

// Candidate assessment portal. Everything comes from /api/portal/* using the invitation token in a
// request header. Nothing here imports the HR mock store, the seed or any scoring code: the browser
// never holds answer keys, and the timer shown is only a view of the server's deadline.
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, ArrowRight, Camera, CheckCircle2, Clock, CloudOff, Code2, Flag, Loader2, PlayCircle, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";

type Overview = {
  status: "Pending" | "Sent" | "Started" | "Completed";
  candidateFirstName: string;
  jobTitle: string;
  assessmentName: string;
  durationMin: number;
  passScore: number;
  questionCount: number;
  sections: { name: string; count: number }[];
  expiresAt: string;
  attempt: { status: string; startedAt: string | null; deadlineAt: string | null; submittedAt: string | null; durationMin: number };
  serverNow: string;
};
type Q = { id: string; text: string; type: string; options: string[]; difficulty: string; marks: number };
type C = { id: string; title: string; difficulty: string; languages: string[]; description: string; starter: string; timeLimit: number; samples: { input: string; expected: string }[]; marks: number; runnable?: boolean; entry?: string };
/** Result of "Run code" on the sample tests. */
type RunOut = { results: { input: string; expected: string; pass: boolean; actual: string | null; error: string | null; logs: string[]; ms: number }[]; passed: number; total: number };
type Item = { kind: "q"; q: Q; section: string } | { kind: "c"; c: C; section: string };
type Delta = { answers: Record<string, number | null>; code: Record<string, string>; flagged?: string[]; currentIndex?: number };
type Res<T> = { ok: true; data: T } | { ok: false; status: number; error: string; details?: { status?: string } };

const TOKEN_HEADER = "x-invitation-token";
const emptyDelta = (): Delta => ({ answers: {}, code: {} });
const isEmpty = (d: Delta) => !Object.keys(d.answers).length && !Object.keys(d.code).length && d.flagged === undefined && d.currentIndex === undefined;
const profileStorageKey = (token: string) => {
  let hash = 2166136261;
  for (const char of token) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return `tf-assessment-profile-${hash.toString(36)}`;
};
/** Candidate-facing labels: multiple-choice questions are one block (no Aptitude/Reasoning/Technical names). */
const sectionLabel = (s: string) => (s === "Coding" ? "Coding challenges" : "Questions");
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <div className="grid size-8 place-items-center rounded-lg bg-ai text-primary-foreground">
            <Sparkles className="size-4" />
          </div>
          <span className="font-semibold">TalentFlow</span>
          <span className="text-sm text-muted-foreground">· Candidate assessment</span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className={cn("mx-auto px-4 py-8", wide ? "max-w-6xl" : "max-w-2xl")}>{children}</main>
    </div>
  );
}

function Notice({ icon: Icon, tone, title, body }: { icon: typeof XCircle; tone: string; title: string; body: React.ReactNode }) {
  return (
    <Shell>
      <div className="rounded-2xl border bg-card p-8 text-center shadow-card">
        <Icon className={cn("mx-auto size-12", tone)} />
        <h1 className="mt-4 text-xl font-semibold">{title}</h1>
        <div className="mt-2 text-sm text-muted-foreground">{body}</div>
      </div>
    </Shell>
  );
}

export function CandidatePortal({ token }: { token: string }) {
  const call = useCallback(
    async <T,>(path: string, init: { method?: string; body?: unknown } = {}): Promise<Res<T>> => {
      try {
        const res = await fetch(`/api/portal${path}`, {
          method: init.method ?? "GET",
          headers: { [TOKEN_HEADER]: token, ...(init.body !== undefined && { "Content-Type": "application/json" }) },
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
          cache: "no-store",
          credentials: "omit",
        });
        const data = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, data: data as T } : { ok: false, status: res.status, error: (data as { error?: string }).error ?? "Request failed", details: (data as { details?: { status?: string } }).details };
      } catch {
        return { ok: false, status: 0, error: "You appear to be offline." };
      }
    },
    [token]
  );

  const [phase, setPhase] = useState<"loading" | "error" | "verify" | "photo" | "instructions" | "running" | "submitting" | "done">("loading");
  const [error, setError] = useState<{ status: number; message: string; kind?: string } | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [code, setCode] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const [deadline, setDeadline] = useState(0);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [consent, setConsent] = useState(false);
  const [review, setReview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [starting, setStarting] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [runs, setRuns] = useState<Record<string, RunOut>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [profilePhoto, setProfilePhoto] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "offline">("saved");
  const pending = useRef<Delta>(emptyDelta());
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitted = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const localProfileKey = profileStorageKey(token);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(localProfileKey);
      if (saved) {
        const profile = JSON.parse(saved) as { name?: unknown; email?: unknown; photo?: unknown };
        if (typeof profile.name === "string" && typeof profile.photo === "string") {
          setProfileName(profile.name);
          if (typeof profile.email === "string") setProfileEmail(profile.email);
          setProfilePhoto(profile.photo);
        } else {
          setProfileError("The saved profile details are invalid. Please enter your details again.");
        }
      }
    } catch {
      setProfileError("Could not read the saved profile from this browser. Please enter your details again.");
    } finally {
      setProfileReady(true);
    }
  }, [localProfileKey]);

  useEffect(() => {
    if (!profileReady) return;
    try {
      window.localStorage.setItem(localProfileKey, JSON.stringify({ name: profileName, email: profileEmail, photo: profilePhoto }));
    } catch {
      setProfileError("Could not save your profile in this browser. Free some browser storage and try again.");
    }
  }, [localProfileKey, profileName, profileEmail, profilePhoto, profileReady]);

  useEffect(() => {
    if (!cameraOpen) return;
    const video = videoRef.current;
    if (video && cameraStream.current) {
      video.srcObject = cameraStream.current;
      void video.play().catch(() => setProfileError("Could not start the camera preview. Check your browser's camera permission."));
    }
    return () => {
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null;
    };
  }, [cameraOpen]);

  const sync = (serverNow: string) => setOffset(new Date(serverNow).getTime() - Date.now());

  const fail = (r: { status: number; error: string; details?: { status?: string } }) => {
    setError({ status: r.status, message: r.error, kind: r.details?.status });
    setPhase("error");
  };

  const loadOverview = useCallback(async () => {
    const r = await call<Overview>("");
    if (!r.ok) return fail(r), null;
    setOv(r.data);
    sync(r.data.serverNow);
    return r.data;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call]);

  const loadQuestions = useCallback(async () => {
    const r = await call<{ questions: Q[]; challenges: C[]; saved: { answers: Record<string, number>; code: Record<string, string>; flagged: string[]; currentIndex: number }; deadlineAt: string; serverNow: string }>("/questions");
    if (!r.ok) {
      if (r.status === 409) {
        await loadOverview();
        setPhase("done");
        return;
      }
      return fail(r);
    }
    const its: Item[] = [...r.data.questions.map((q) => ({ kind: "q" as const, q, section: "Questions" })), ...r.data.challenges.map((c) => ({ kind: "c" as const, c, section: "Coding" }))];
    setItems(its);
    setAnswers(r.data.saved.answers ?? {});
    setCode(r.data.saved.code ?? {});
    setFlagged(r.data.saved.flagged ?? []);
    setCurrent(Math.min(r.data.saved.currentIndex ?? 0, Math.max(0, its.length - 1)));
    setDeadline(new Date(r.data.deadlineAt).getTime());
    sync(r.data.serverNow);
    setPhase("running");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call, loadOverview]);

  useEffect(() => {
    void (async () => {
      const o = await loadOverview();
      if (!o) return;
      if (o.status === "Completed") setPhase("done");
      else if (o.attempt.status === "In Progress") await loadQuestions();
      else setPhase("verify");
    })();
  }, [loadOverview, loadQuestions]);

  /* ------------------------------ autosave ------------------------------ */
  const finishFromServer = useCallback(async () => {
    submitted.current = true;
    await loadOverview();
    setPhase("done");
  }, [loadOverview]);

  const flush = useCallback(async () => {
    if (inFlight.current || isEmpty(pending.current) || submitted.current) return;
    inFlight.current = true;
    const delta = pending.current;
    pending.current = emptyDelta();
    setSaveState("saving");
    const r = await call<{ savedAt: string; serverNow: string; deadlineAt: string }>("/answers", { method: "PUT", body: delta });
    inFlight.current = false;
    if (r.ok) {
      sync(r.data.serverNow);
      setDeadline(new Date(r.data.deadlineAt).getTime());
      if (isEmpty(pending.current)) setSaveState("saved");
      else void flush();
      return;
    }
    if (r.status === 0 || r.status === 429 || r.status >= 500) {
      // Keep the unsaved changes (newer edits win) and retry.
      const p = pending.current;
      pending.current = { answers: { ...delta.answers, ...p.answers }, code: { ...delta.code, ...p.code }, flagged: p.flagged ?? delta.flagged, currentIndex: p.currentIndex ?? delta.currentIndex };
      setSaveState("offline");
      timer.current = setTimeout(() => void flush(), 3000);
      return;
    }
    if (r.status === 409 || r.status === 410) {
      toast(r.error);
      await finishFromServer();
      return;
    }
    setSaveState("saved");
    toast.error(r.error);
  }, [call, finishFromServer]);

  const queue = useCallback(
    (d: Partial<Delta>) => {
      const p = pending.current;
      pending.current = { answers: { ...p.answers, ...d.answers }, code: { ...p.code, ...d.code }, flagged: d.flagged ?? p.flagged, currentIndex: d.currentIndex ?? p.currentIndex };
      setSaveState("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 700);
    },
    [flush]
  );

  useEffect(() => {
    // The link is single-use once started: leaving the page submits the assessment when it is reopened.
    // Ask before leaving, and send any unsaved answers on the way out (keepalive survives the tab closing).
    const warn = (e: BeforeUnloadEvent) => {
      if (phase === "running" && !submitted.current) e.preventDefault();
    };
    const onHide = () => {
      const d = pending.current;
      if (phase !== "running" || submitted.current || isEmpty(d)) return;
      pending.current = emptyDelta();
      void fetch("/api/portal/answers", { method: "PUT", keepalive: true, credentials: "omit", headers: { [TOKEN_HEADER]: token, "Content-Type": "application/json" }, body: JSON.stringify(d) }).catch(() => undefined);
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", onHide);
    const online = () => void flush();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("online", online);
    };
  }, [flush, phase, token]);

  /* ------------------------------ timer + submit ------------------------------ */
  const remaining = deadline ? Math.max(0, Math.round((deadline - (now + offset)) / 1000)) : 0;

  const doSubmit = useCallback(
    async (auto = false) => {
      if (submitted.current) return;
      submitted.current = true;
      if (timer.current) clearTimeout(timer.current);
      setConfirm(false);
      setPhase("submitting");
      const final = pending.current;
      pending.current = emptyDelta();
      for (let i = 0; i < 5; i++) {
        const r = await call<{ attemptStatus: string }>("/submit", { method: "POST", body: isEmpty(final) ? {} : { final } });
        if (r.ok || (r.status !== 0 && r.status < 500 && r.status !== 429)) {
          if (!r.ok && r.status !== 409) toast.error(r.error);
          if (auto) toast("Time is up — your answers were submitted automatically.");
          await loadOverview();
          setPhase("done");
          return;
        }
        await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
      }
      // The server will still close the attempt at the deadline with the last saved answers.
      submitted.current = false;
      setPhase("running");
      toast.error("Couldn't reach the server to submit. Check your connection and try again — your saved answers are safe.");
    },
    [call, loadOverview]
  );

  useEffect(() => {
    if (phase !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase === "running" && deadline && remaining === 0) void doSubmit(true);
  }, [phase, deadline, remaining, doSubmit]);

  const identity = () => ({ email: profileEmail.trim() });

  /** Step 1: the server checks the email against the invitation (the name is already known). Wrong details stay on this screen. */
  const verify = async () => {
    setProfileError(null);
    setVerifying(true);
    const r = await call<{ verified: true; name: string }>("/verify", { method: "POST", body: identity() });
    setVerifying(false);
    if (r.ok) {
      setProfileName(r.data.name);
      return setPhase("photo");
    }
    if (r.status === 400 || r.status === 403 || r.status === 429) return setProfileError(r.error);
    fail(r);
  };

  /** Step 2: upload the captured photo (shown to the recruiter on the candidate profile), then continue. */
  const savePhotoAndContinue = async () => {
    setProfileError(null);
    setSavingPhoto(true);
    const r = await call<{ saved: true }>("/photo", { method: "POST", body: { ...identity(), photo: profilePhoto } });
    setSavingPhoto(false);
    if (r.ok) return setPhase("instructions");
    if (r.status === 403) {
      setPhase("verify");
      return setProfileError(r.error);
    }
    if (r.status === 0 || r.status === 400 || r.status === 429 || r.status >= 500) return setProfileError(r.error);
    fail(r);
  };

  const start = async () => {
    if (!profilePhoto) {
      setPhase("photo");
      setProfileError("Capture your photo before starting.");
      return;
    }
    setStarting(true);
    const r = await call<Overview>("/start", { method: "POST", body: identity() });
    setStarting(false);
    if (!r.ok) {
      if (r.details?.status === "PhotoRequired") {
        setPhase("photo");
        return setProfileError(r.error);
      }
      if (r.status === 400 || r.status === 403 || r.status === 429) {
        setPhase("verify");
        return setProfileError(r.error);
      }
      return fail(r);
    }
    setOv(r.data);
    await loadQuestions();
  };

  const openCamera = async () => {
    setProfileError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setProfileError("Camera capture is not available in this browser. Use a secure browser context and allow camera access.");
      return;
    }
    try {
      cameraStream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setCameraOpen(true);
    } catch (e) {
      setProfileError(e instanceof Error ? `Could not access the camera: ${e.message}` : "Could not access the camera. Check your browser's camera permission.");
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setProfileError("The camera is not ready yet. Wait for the preview and try again.");
      return;
    }
    try {
      const scale = Math.min(1, 512 / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) {
        setProfileError("Could not capture the photo. Please try again.");
        return;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      setProfilePhoto(canvas.toDataURL("image/jpeg", 0.82));
      setCameraOpen(false);
      setProfileError(null);
    } catch {
      setProfileError("Could not capture the photo. Check available browser storage and try again.");
    }
  };

  /* ------------------------------ screens ------------------------------ */
  if (phase === "loading")
    return (
      <Shell>
        <div className="grid place-items-center py-24 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      </Shell>
    );
  if (phase === "error" && error) {
    if (error.status === 404) return <Notice icon={XCircle} tone="text-destructive" title="Invalid assessment link" body={error.message} />;
    if (error.kind === "Expired") return <Notice icon={Clock} tone="text-warning" title="This invitation has expired" body={error.message} />;
    if (error.kind === "Revoked") return <Notice icon={XCircle} tone="text-destructive" title="This invitation was withdrawn" body={error.message} />;
    return <Notice icon={AlertTriangle} tone="text-warning" title="We couldn't open this assessment" body={error.message} />;
  }
  if (phase === "submitting") return <Notice icon={Loader2} tone="animate-spin text-primary" title="Submitting your answers…" body="Please don't close this window." />;
  if (!ov) return null;

  if (phase === "done")
    return (
      <Shell>
        <div className="rounded-2xl border bg-card p-8 text-center shadow-card" data-testid="portal-done">
          <CheckCircle2 className="mx-auto size-12 text-success" />
          <h1 className="mt-4 text-xl font-semibold">Assessment submitted</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Thank you, {profileName.trim() || ov.candidateFirstName}. Your responses for {ov.assessmentName} were recorded{ov.attempt.submittedAt ? ` on ${when(ov.attempt.submittedAt)}` : ""}.
          </p>
          {ov.attempt.status === "Auto Submitted" && <p className="mt-2 text-sm text-muted-foreground">Your saved answers were submitted automatically (time ran out, or the link was opened again after starting).</p>}
          <p className="mt-4 text-sm">The recruiter will review your assessment and contact you about next steps.</p>
          <p className="mt-4 text-xs text-muted-foreground">You can close this window. This link can&apos;t be used again.</p>
        </div>
      </Shell>
    );

  const steps = (n: number) => (
    <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
      Step {n} of 3 · {["Verify your details", "Capture your photo", "Instructions"][n - 1]}
    </p>
  );

  if (phase === "verify")
    return (
      <Shell>
        <div className="rounded-2xl border bg-card p-8 shadow-card">
          {steps(1)}
          <p className="text-sm text-muted-foreground">Hi {ov.candidateFirstName},</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Welcome to your assessment</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You&apos;ve been invited to the <b className="text-foreground">{ov.assessmentName}</b> for the <b className="text-foreground">{ov.jobTitle}</b> role.
          </p>
          <div className="mt-6 grid grid-cols-3 gap-3 text-center">
            {[
              ["Questions", ov.questionCount],
              ["Duration", `${ov.durationMin} min`],
              ["Pass mark", `${ov.passScore}%`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-muted/50 p-3">
                <p className="text-lg font-semibold">{v}</p>
                <p className="text-xs text-muted-foreground">{k}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Link valid until {when(ov.expiresAt)}.</p>
          <form
            className="mt-6 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <p className="text-sm">Confirm it&apos;s you: enter the email address you applied with.</p>
            <label htmlFor="candidate-profile-email" className="block text-sm font-medium">Email address</label>
            <input
              id="candidate-profile-email"
              type="email"
              value={profileEmail}
              onChange={(e) => (setProfileEmail(e.target.value), setProfileError(null))}
              autoComplete="email"
              maxLength={254}
              placeholder="you@example.com"
              className="h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            {profileError && <p role="alert" className="text-sm text-destructive">{profileError}</p>}
            <Button type="submit" className="mt-3 w-full" disabled={!profileReady || verifying || !profileEmail.trim()}>
              {verifying ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />} Verify &amp; continue
            </Button>
          </form>
        </div>
      </Shell>
    );

  if (phase === "photo")
    return (
      <Shell>
        <div className="rounded-2xl border bg-card p-8 shadow-card">
          {steps(2)}
          <h1 className="text-xl font-semibold">Capture your photo</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <CheckCircle2 className="mr-1 inline size-4 text-success" />
            Details verified for {profileName.trim()}. Now take a clear photo of your face.
          </p>
          <div className="mt-6 space-y-3">
            <div className="rounded-xl border p-4">
              <p className="mb-3 text-sm font-medium">Profile photo</p>
              {cameraOpen ? (
                <div className="space-y-3">
                  <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full rounded-lg bg-muted object-cover" aria-label="Camera preview" />
                  <div className="flex gap-2">
                    <Button onClick={capturePhoto}><Camera className="size-4" /> Capture photo</Button>
                    <Button variant="outline" onClick={() => setCameraOpen(false)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-4">
                  {profilePhoto ? (
                    <Image src={profilePhoto} alt="Captured profile photo" width={80} height={80} unoptimized className="size-20 rounded-full border object-cover" />
                  ) : (
                    <div className="grid size-20 place-items-center rounded-full bg-muted text-muted-foreground">
                      <Camera className="size-6" />
                    </div>
                  )}
                  <Button variant="outline" onClick={openCamera}>
                    <Camera className="size-4" /> {profilePhoto ? "Retake photo" : "Open camera"}
                  </Button>
                </div>
              )}
              <p className="mt-3 text-xs text-muted-foreground">Your photo is shared with the recruiter to confirm your identity for this assessment.</p>
            </div>
            {profileError && <p role="alert" className="text-sm text-destructive">{profileError}</p>}
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="outline" disabled={cameraOpen || savingPhoto} onClick={() => (setProfileError(null), setPhase("verify"))}>
              <ArrowLeft className="size-4" /> Back
            </Button>
            <Button className="flex-1" disabled={!profilePhoto || cameraOpen || savingPhoto} onClick={() => void savePhotoAndContinue()}>
              {savingPhoto ? <Loader2 className="size-4 animate-spin" /> : null} Continue <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </Shell>
    );

  if (phase === "instructions")
    return (
      <Shell>
        <div className="rounded-2xl border bg-card p-8 shadow-card">
          {steps(3)}
          <h1 className="text-xl font-semibold">Instructions</h1>
          <ul className="mt-4 space-y-2 text-sm">
            <li>
              • You have <b>{ov.durationMin} minutes</b> from the moment you click <b>Start assessment</b>. The timer runs on our server and can&apos;t be paused — refreshing or closing the page doesn&apos;t stop it. Answers are submitted automatically when time runs out.
            </li>
            <li>• You can move between questions freely, and flag questions to revisit.</li>
            <li>• Your answers are saved to our server as you go.</li>
            <li>
              • <b>This link works only once.</b> Don&apos;t close, refresh or leave this tab after you start — if the link is opened again, the answers you&apos;ve given so far are submitted automatically and the assessment ends.
            </li>
            <li>• Review all answers before the final submit — you can submit only once.</li>
            {ov.sections.some((s) => s.name === "Coding") && (
              <li>
                • Coding challenges are in <b>JavaScript</b>. Use <b>Run code</b> to execute your function against the sample tests as often as you like; after you submit, it is also run against hidden tests to score it.
              </li>
            )}
          </ul>
          <div className="mt-5 rounded-xl border p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">What&apos;s included</p>
            <ul className="space-y-1 text-sm">
              {ov.sections.map((s) => (
                <li key={s.name} className="flex justify-between">
                  <span>{s.name === "Coding" ? "Coding challenges" : "Multiple-choice questions"}</span>
                  <span className="font-mono text-muted-foreground">{s.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <label className="mt-5 flex items-start gap-2 text-sm">
            <Checkbox checked={consent} onCheckedChange={(v) => setConsent(Boolean(v))} className="mt-0.5" /> I&apos;ll complete this assessment myself without outside help.
          </label>
          <div className="mt-6 flex gap-2">
            <Button variant="outline" onClick={() => setPhase("photo")}>
              <ArrowLeft className="size-4" /> Back
            </Button>
            <Button className="flex-1" disabled={!consent || starting || !profilePhoto} onClick={start}>
              {starting ? <Loader2 className="size-4 animate-spin" /> : <PlayCircle className="size-4" />} Start assessment
            </Button>
          </div>
        </div>
      </Shell>
    );

  /* ------------------------------ in progress ------------------------------ */
  const sections = [...new Set(items.map((i) => i.section))];
  const idOf = (it: Item) => (it.kind === "q" ? it.q.id : it.c.id);
  const isAnswered = (it: Item) => (it.kind === "q" ? answers[it.q.id] !== undefined : (code[it.c.id] ?? it.c.starter).replace(/\s+/g, "") !== it.c.starter.replace(/\s+/g, ""));
  const answered = items.filter(isAnswered).length;
  const cur = Math.min(current, Math.max(0, items.length - 1));
  const item = items[cur];
  const go = (i: number) => {
    const n = Math.max(0, Math.min(items.length - 1, i));
    setCurrent(n);
    queue({ currentIndex: n });
  };
  const toggleFlag = (id: string) => {
    const next = flagged.includes(id) ? flagged.filter((x) => x !== id) : [...flagged, id];
    setFlagged(next);
    queue({ flagged: next });
  };
  const choose = (qid: string, oi: number | null) => {
    setAnswers((a) => {
      const n = { ...a };
      if (oi === null) delete n[qid];
      else n[qid] = oi;
      return n;
    });
    queue({ answers: { [qid]: oi } });
  };
  const setSource = (cid: string, v: string) => {
    setCode((c) => ({ ...c, [cid]: v }));
    queue({ code: { [cid]: v } });
  };
  /** Execute the current code on the server (sandboxed) against the sample tests. */
  const runSamples = async (c: C) => {
    setRunning(c.id);
    const r = await call<RunOut>("/run", { method: "POST", body: { challengeId: c.id, code: code[c.id] ?? c.starter } });
    setRunning(null);
    if (r.ok) setRuns((m) => ({ ...m, [c.id]: r.data }));
    else toast.error(r.error);
  };
  const low = remaining <= 300;

  const header = (
    <div className="sticky top-0 z-10 -mx-4 mb-6 border-b bg-background/95 px-4 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">{ov.assessmentName}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {answered}/{items.length} answered · {flagged.length} flagged ·
            <span data-testid="save-state" className={cn(saveState === "offline" && "text-destructive")}>
              {saveState === "saved" ? "All changes saved" : saveState === "saving" ? "Saving…" : (
                <>
                  <CloudOff className="inline size-3" /> Offline — retrying
                </>
              )}
            </span>
          </p>
        </div>
        <div className={cn("flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-lg font-semibold", low ? "border-destructive/40 bg-destructive/10 text-destructive" : "")} aria-label="Time remaining">
          <Clock className="size-4" /> {fmt(remaining)}
        </div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-ai transition-all" style={{ width: `${(answered / Math.max(1, items.length)) * 100}%` }} />
      </div>
    </div>
  );

  if (review) {
    const unanswered = items.filter((i) => !isAnswered(i));
    return (
      <Shell wide>
        {header}
        <div className="rounded-2xl border bg-card p-6 shadow-card">
          <h1 className="text-xl font-semibold">Review your answers</h1>
          <p className="mt-1 text-sm text-muted-foreground">Click any question to go back to it.</p>
          <div className="mt-4 grid grid-cols-3 gap-3 text-center text-sm">
            <div className="rounded-xl bg-success/10 p-3">
              <p className="text-xl font-semibold">{answered}</p>Answered
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-xl font-semibold">{unanswered.length}</p>Unanswered
            </div>
            <div className="rounded-xl bg-warning/10 p-3">
              <p className="text-xl font-semibold">{flagged.length}</p>Flagged
            </div>
          </div>
          {sections.map((s) => (
            <div key={s} className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{sectionLabel(s)}</p>
              <div className="flex flex-wrap gap-1.5">
                {items.map((it, i) =>
                  it.section !== s ? null : (
                    <button
                      key={idOf(it)}
                      onClick={() => (go(i), setReview(false))}
                      className={cn("relative size-9 rounded-md border font-mono text-xs", isAnswered(it) ? "border-primary/40 bg-accent" : "bg-card", flagged.includes(idOf(it)) && "ring-2 ring-warning")}
                    >
                      {i + 1}
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
          <div className="mt-6 flex flex-wrap justify-between gap-2">
            <Button variant="outline" onClick={() => setReview(false)}>
              <ArrowLeft className="size-4" /> Back to questions
            </Button>
            <Button onClick={() => setConfirm(true)}>Submit assessment</Button>
          </div>
        </div>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Submit your assessment?</AlertDialogTitle>
              <AlertDialogDescription>
                {unanswered.length ? `${unanswered.length} question(s) are unanswered. ` : "All questions are answered. "}You can&apos;t change your answers after submitting.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep working</AlertDialogCancel>
              <AlertDialogAction onClick={() => void doSubmit()}>Submit</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Shell>
    );
  }

  if (!item) return <Notice icon={AlertTriangle} tone="text-warning" title="No questions" body="This assessment has no questions. Please contact the recruiter." />;
  const id = idOf(item);
  const sectionItems = items.map((it, i) => [it, i] as const).filter(([it]) => it.section === item.section);

  return (
    <Shell wide>
      {header}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Sections">
        {sections.map((s) => {
          const first = items.findIndex((it) => it.section === s);
          const n = items.filter((it) => it.section === s);
          return (
            <button key={s} role="tab" aria-selected={s === item.section} onClick={() => go(first)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", s === item.section ? "border-primary bg-ai text-primary-foreground" : "bg-card hover:border-primary/40")}>
              {sectionLabel(s)} · {n.filter(isAnswered).length}/{n.length}
            </button>
          );
        })}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="rounded-2xl border bg-card p-6 shadow-card">
          <div className="mb-4 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              Question {cur + 1} of {items.length}
              {item.kind === "q" ? ` · ${item.q.difficulty} · ${item.q.marks} mark` : " · Coding"}
            </p>
            <Button size="sm" variant={flagged.includes(id) ? "secondary" : "ghost"} onClick={() => toggleFlag(id)}>
              <Flag className={cn("size-4", flagged.includes(id) && "fill-warning text-warning")} /> {flagged.includes(id) ? "Flagged" : "Flag for review"}
            </Button>
          </div>

          {item.kind === "q" ? (
            <>
              <p className="text-base font-medium leading-relaxed">{item.q.text}</p>
              <div className="mt-5 space-y-2" role="radiogroup">
                {item.q.options.map((o, oi) => {
                  const chosen = answers[item.q.id] === oi;
                  return (
                    <button
                      key={oi}
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => choose(item.q.id, oi)}
                      className={cn("flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm transition", chosen ? "border-primary bg-accent/60" : "hover:border-primary/40")}
                    >
                      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border font-mono text-xs", chosen && "border-primary bg-ai text-primary-foreground")}>{String.fromCharCode(65 + oi)}</span>
                      {o}
                    </button>
                  );
                })}
              </div>
              {answers[item.q.id] !== undefined && (
                <button className="mt-3 text-xs text-muted-foreground underline" onClick={() => choose(item.q.id, null)}>
                  Clear answer
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Code2 className="size-5 text-primary" />
                <p className="text-base font-semibold">{item.c.title}</p>
                <span className="text-xs text-muted-foreground">
                  {item.c.difficulty} · {item.c.languages.join(" / ")}
                </span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{item.c.description}</p>
              {item.c.samples.length > 0 && (
                <div className="mt-3 rounded-lg bg-muted/50 p-3 text-xs">
                  <p className="mb-1 font-semibold">Sample tests</p>
                  {item.c.samples.map((t, i) => (
                    <p key={i} className="font-mono">
                      {t.input} → {t.expected}
                    </p>
                  ))}
                </div>
              )}
              <textarea
                aria-label="Code editor"
                spellCheck={false}
                value={code[item.c.id] ?? item.c.starter}
                onChange={(e) => setSource(item.c.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const s = el.selectionStart;
                    setSource(item.c.id, el.value.slice(0, s) + "  " + el.value.slice(el.selectionEnd));
                    requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
                  }
                }}
                className="mt-3 h-72 w-full resize-y rounded-lg border bg-navy p-3 font-mono text-xs leading-relaxed text-navy-foreground outline-none focus:ring-2 focus:ring-primary"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {item.c.runnable && (
                  <Button size="sm" onClick={() => void runSamples(item.c)} disabled={running === item.c.id} data-testid="run-code">
                    {running === item.c.id ? <Loader2 className="size-4 animate-spin" /> : <PlayCircle className="size-4" />} Run code
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSource(item.c.id, item.c.starter)}>
                  Reset code
                </Button>
                <span className="text-xs text-muted-foreground">
                  {item.c.runnable
                    ? "Saved automatically. Run checks the sample tests; hidden tests are run after you submit."
                    : "Your code is saved automatically and checked after you submit."}
                </span>
              </div>
              {item.c.runnable && runs[item.c.id] && (
                <div className="mt-3 rounded-lg border" data-testid="run-results">
                  <p className={cn("border-b px-3 py-2 text-sm font-medium", runs[item.c.id].passed === runs[item.c.id].total ? "text-success" : "text-destructive")}>
                    {runs[item.c.id].passed}/{runs[item.c.id].total} sample tests passed
                  </p>
                  <ul className="divide-y text-xs">
                    {runs[item.c.id].results.map((t, i) => (
                      <li key={i} className="space-y-1 px-3 py-2 font-mono">
                        <p className="flex items-center gap-2 font-sans font-medium">
                          {t.pass ? <CheckCircle2 className="size-3.5 text-success" /> : <XCircle className="size-3.5 text-destructive" />} Test {i + 1}
                          <span className="font-normal text-muted-foreground">{t.ms} ms</span>
                        </p>
                        <p>
                          <span className="text-muted-foreground">input </span>
                          {t.input}
                        </p>
                        <p>
                          <span className="text-muted-foreground">expected </span>
                          {t.expected}
                        </p>
                        {t.error ? (
                          <p className="text-destructive">{t.error}</p>
                        ) : (
                          <p className={t.pass ? "text-success" : "text-destructive"}>
                            <span className="text-muted-foreground">returned </span>
                            {t.actual}
                          </p>
                        )}
                        {t.logs.length > 0 && (
                          <pre className="mt-1 whitespace-pre-wrap rounded bg-muted px-2 py-1 text-[11px] text-muted-foreground">{t.logs.join("\n")}</pre>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <div className="mt-6 flex flex-wrap justify-between gap-2 border-t pt-4">
            <Button variant="outline" disabled={cur === 0} onClick={() => go(cur - 1)}>
              <ArrowLeft className="size-4" /> Previous
            </Button>
            {cur < items.length - 1 ? (
              <Button onClick={() => go(cur + 1)}>
                Next <ArrowRight className="size-4" />
              </Button>
            ) : (
              <Button onClick={() => setReview(true)}>Review & submit</Button>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border bg-card p-4 shadow-card">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{sectionLabel(item.section)}</p>
            <div className="grid grid-cols-6 gap-1.5">
              {sectionItems.map(([it, i]) => (
                <button
                  key={idOf(it)}
                  onClick={() => go(i)}
                  aria-label={`Question ${i + 1}`}
                  className={cn("size-8 rounded-md border font-mono text-[11px]", i === cur ? "border-primary bg-ai text-primary-foreground" : isAnswered(it) ? "border-primary/40 bg-accent" : "bg-card", flagged.includes(idOf(it)) && "ring-2 ring-warning")}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-1 text-[11px] text-muted-foreground">
              <p className="flex items-center gap-1.5">
                <span className="size-3 rounded border border-primary/40 bg-accent" /> Answered
              </p>
              <p className="flex items-center gap-1.5">
                <span className="size-3 rounded border ring-2 ring-warning" /> Flagged
              </p>
            </div>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setReview(true)}>
            <ShieldCheck className="size-4" /> Review & submit
          </Button>
        </aside>
      </div>
    </Shell>
  );
}
