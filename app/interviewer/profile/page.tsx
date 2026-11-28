"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, Initials, PageHeader, Panel, StatCard } from "@/components/ui-kit";
import { SkillPicker } from "@/components/skill-picker";
import { useInterviewerId } from "@/components/session";
import { interviewerActions, useDb } from "@/lib/mock/store";

export default function InterviewerProfilePage() {
  const db = useDb();
  const me = useInterviewerId();
  const p = db.interviewers.find((x) => x.id === me);
  const [skills, setSkills] = useState<string[]>([]);
  const [bio, setBio] = useState("");
  const [max, setMax] = useState("5");
  useEffect(() => {
    if (p) {
      setSkills(p.skills);
      setBio(p.bio);
      setMax(String(p.maxPerWeek));
    }
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const mine = db.interviews.filter((i) => i.interviewerId === me);
  const fbs = db.feedbacks.filter((f) => f.interviewerId === me);
  const hires = fbs.filter((f) => f.recommendation === "Hire" || f.recommendation === "Strong Hire").length;
  const dirty = skills.join() !== p.skills.join() || bio !== p.bio || Number(max) !== p.maxPerWeek;

  return (
    <>
      <PageHeader title="My profile" />
      <div className="relative mb-6 overflow-hidden rounded-xl bg-hero p-6 text-navy-foreground">
        <div className="absolute inset-0 grid-bg opacity-50" />
        <div className="relative flex items-center gap-4">
          <Initials name={p.name} className="size-16 bg-ai text-lg text-primary-foreground" />
          <div>
            <p className="text-xl font-semibold">{p.name}</p>
            <p className="text-sm text-navy-foreground/70">
              {p.title} · {p.department} · {p.experienceYears} yrs
            </p>
            <p className="font-mono text-xs text-navy-foreground/60">{p.email}</p>
          </div>
        </div>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Interviews assigned" value={mine.length} />
        <StatCard label="Scorecards submitted" value={fbs.length} />
        <StatCard label="Avg. rating given" value={fbs.length ? (fbs.reduce((a, f) => a + f.overall, 0) / fbs.length).toFixed(1) : "—"} />
        <StatCard label="Hire recommendations" value={fbs.length ? `${Math.round((hires / fbs.length) * 100)}%` : "—"} />
      </div>
      <Panel title="Expertise & preferences" action={<span className="text-xs text-muted-foreground">Used by the interviewer recommendation engine</span>}>
        <div className="grid gap-4">
          <div>
            <p className="mb-1.5 text-sm font-medium">Skills</p>
            <SkillPicker value={skills} onChange={setSkills} />
          </div>
          <p className="text-xs text-muted-foreground">Domains: {p.domains.join(", ")}</p>
          <Field label="Max interviews per week">
            <Input type="number" min={1} max={20} value={max} onChange={(e) => setMax(e.target.value)} className="w-32" />
          </Field>
          <Field label="Bio">
            <Textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={!dirty} onClick={() => (setSkills(p.skills), setBio(p.bio), setMax(String(p.maxPerWeek)))}>
              Discard
            </Button>
            <Button
              disabled={!dirty}
              onClick={() => {
                if (!skills.length) return toast.error("Add at least one skill");
                if (!(Number(max) >= 1 && Number(max) <= 20)) return toast.error("Max per week must be 1–20");
                interviewerActions.updateProfile(me, { skills, bio: bio.trim(), maxPerWeek: Number(max) });
                toast.success("Profile updated");
              }}
            >
              Save profile
            </Button>
          </div>
        </div>
      </Panel>
    </>
  );
}
