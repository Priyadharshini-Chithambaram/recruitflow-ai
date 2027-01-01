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
      <div className="mb-6 flex items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-card">
        <Initials name={p.name} className="size-14 bg-primary text-base text-primary-foreground" />
        <div>
          <p className="text-lg font-semibold text-foreground">{p.name}</p>
          <p className="text-sm text-muted-foreground">
            {p.title} · {p.department} · {p.experienceYears} yrs
          </p>
          <p className="font-mono text-xs text-muted-foreground">{p.email}</p>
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
            <Input type="number" min={1} max={40} value={max} onChange={(e) => setMax(e.target.value)} className="w-32" />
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
              onClick={async () => {
                if (!skills.length) return toast.error("Add at least one skill");
                if (!(Number.isInteger(Number(max)) && Number(max) >= 1 && Number(max) <= 40)) return toast.error("Max per week must be a whole number from 1 to 40");
                const r = await interviewerActions.updateProfile(me, { skills, bio: bio.trim(), maxPerWeek: Number(max) });
                if (r.ok) toast.success("Profile updated");
                else toast.error(r.error);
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
