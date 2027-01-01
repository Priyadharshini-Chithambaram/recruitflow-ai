"use client";

import { DEFAULT_DEPARTMENT, DEPARTMENT_NAMES } from "@/lib/departments";
import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, ExternalLink, Loader2, Mail, Pencil, Phone, Plus, Search, Send, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState, Field, FilterSelect, Initials, opts, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { interviewerActions, useDb } from "@/lib/mock/store";
import type { Interviewer } from "@/lib/mock/types";
import { rankInterviewers, todayIn, weekStartOf, addDays } from "@/lib/scheduling";

const defaultDepartments = DEPARTMENT_NAMES;

const availableSkillCatalog = [
  "React",
  "TypeScript",
  "Node.js",
  "Next.js",
  "JavaScript",
  "Python",
  "Django",
  "FastAPI",
  "Java",
  "Spring Boot",
  "Go",
  "SQL",
  "PostgreSQL",
  "MongoDB",
  "Redis",
  "Kafka",
  "AWS",
  "GCP",
  "Docker",
  "Kubernetes",
  "GraphQL",
  "REST APIs",
  "System Design",
  "Microservices",
  "Testing",
  "Jest",
  "Cypress",
  "Tailwind CSS",
  "Redux",
  "Figma",
  "Design Systems",
  "UI/UX",
  "Prototyping",
  "User Research",
  "Product Roadmap",
  "Agile / Scrum",
  "Talent Sourcing",
  "ATS Management",
  "HR Operations",
  "Behavioral Interviewing",
];

interface InterviewerFormData {
  name: string;
  email: string;
  phone: string;
  title: string;
  department: string;
  experienceYears: number;
  maxPerWeek: number;
  skills: string[];
  domains: string;
  bio: string;
}

const emptyForm: InterviewerFormData = {
  name: "",
  email: "",
  phone: "",
  title: "Senior Engineer",
  department: DEFAULT_DEPARTMENT,
  experienceYears: 6,
  maxPerWeek: 5,
  skills: ["React", "TypeScript", "Node.js"],
  domains: DEFAULT_DEPARTMENT,
  bio: "",
};

const STATUS_FILTERS = ["Pending activation", "Active", "Inactive"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function InterviewersPage() {
  const db = useDb();
  const jobs = db.jobs.filter((j) => j.status === "Active");
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<InterviewerFormData>(emptyForm);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [customSkillInput, setCustomSkillInput] = useState("");

  // Delete dialog state
  const [deletingInterviewer, setDeletingInterviewer] = useState<Interviewer | null>(null);

  const job = db.jobs.find((j) => j.id === jobId);
  // Same deterministic ranking the scheduler uses, previewed for the job's minimum experience.
  const weekLoad = useMemo(() => {
    const from = weekStartOf(todayIn());
    const to = addDays(from, 7);
    const m = new Map<string, number>();
    for (const i of db.interviews) if (i.status !== "Cancelled" && i.date >= from && i.date < to) m.set(i.interviewerId, (m.get(i.interviewerId) ?? 0) + 1);
    return m;
  }, [db.interviews]);
  const recs = useMemo(
    () =>
      job
        ? rankInterviewers(
            { jobSkills: job.skills, candidateSkills: [], candidateExperience: job.minExp ?? 0, department: job.department },
            db.interviewers.map((i) => ({ ...i, accountActive: i.accountStatus === "Active" })),
            (id) => weekLoad.get(id) ?? 0,
          ).filter((r) => r.eligible)
        : [],
    [job, db.interviewers, weekLoad],
  );

  // Filter interviewers
  const filteredInterviewers = db.interviewers.filter((p) => {
    const matchDept = deptFilter === "all" || p.department === deptFilter;
    const matchStatus = statusFilter === "all" || p.accountStatus === statusFilter;
    const matchSearch =
      search.trim() === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.title.toLowerCase().includes(search.toLowerCase()) ||
      p.email.toLowerCase().includes(search.toLowerCase()) ||
      p.skills.some((s) => s.toLowerCase().includes(search.toLowerCase())) ||
      p.domains.some((d) => d.toLowerCase().includes(search.toLowerCase()));
    return matchDept && matchStatus && matchSearch;
  });

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(emptyForm);
    setFormErrors({});
    setCustomSkillInput("");
    setModalOpen(true);
  };

  const openEditModal = (iv: Interviewer) => {
    setEditingId(iv.id);
    setFormData({
      name: iv.name,
      email: iv.email,
      phone: iv.phone ?? "",
      title: iv.title,
      department: iv.department,
      experienceYears: iv.experienceYears,
      maxPerWeek: iv.maxPerWeek,
      skills: [...iv.skills],
      domains: iv.domains.join(", "),
      bio: iv.bio,
    });
    setFormErrors({});
    setCustomSkillInput("");
    setModalOpen(true);
  };

  const handleAddSkill = (skill: string) => {
    const trimmed = skill.trim();
    if (!trimmed) return;
    if (!formData.skills.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setFormData((prev) => ({
        ...prev,
        skills: [...prev.skills, trimmed],
      }));
      if (formErrors.skills) {
        setFormErrors((prev) => {
          const next = { ...prev };
          delete next.skills;
          return next;
        });
      }
    }
    setCustomSkillInput("");
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setFormData((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skillToRemove),
    }));
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.name.trim()) errors.name = "Interviewer full name is required";
    if (!EMAIL_RE.test(formData.email.trim())) {
      errors.email = "Valid email address is required";
    }
    if (!formData.title.trim()) errors.title = "Job title is required";
    if (formData.phone.trim() && !/^\+?[0-9 ()-]{7,20}$/.test(formData.phone.trim())) errors.phone = "Use digits, spaces, dashes or a leading +";
    if (!Number.isInteger(formData.experienceYears) || formData.experienceYears < 0 || formData.experienceYears > 50) errors.experienceYears = "Experience must be a whole number between 0 and 50";
    if (!Number.isInteger(formData.maxPerWeek) || formData.maxPerWeek < 1 || formData.maxPerWeek > 40) errors.maxPerWeek = "Between 1 and 40 interviews per week";
    if (formData.skills.length === 0) errors.skills = "At least one skill is required";
    if (!formData.domains.trim()) errors.domains = "At least one domain is required";

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) {
      toast.error("Please fill in all required fields");
      return;
    }

    const payload = {
      name: formData.name.trim(),
      email: formData.email.trim().toLowerCase(),
      phone: formData.phone.trim(),
      title: formData.title.trim(),
      department: formData.department,
      experienceYears: Number(formData.experienceYears),
      maxPerWeek: Number(formData.maxPerWeek),
      skills: formData.skills,
      domains: formData.domains
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean),
      bio: formData.bio.trim(),
    };

    setSaving(true);
    const res = editingId ? await interviewerActions.update(editingId, payload) : await interviewerActions.create(payload);
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const d = res.value.delivery;
    if (!editingId) {
      if (d?.sent) toast.success(`${payload.name} added. An activation link was emailed to ${payload.email} (valid for 72 hours).`);
      else toast.warning(`${payload.name} added, but the activation email couldn't be sent${d && !d.sent ? `: ${d.error}` : ""}. Use "Resend invite" once email is working.`);
    } else if (d) {
      (d.sent ? toast.success : toast.warning)(d.sent ? `Saved. A new activation link was sent to ${payload.email}; the old link no longer works.` : `Saved, but the new activation email couldn't be sent: ${d.error}`);
    } else toast.success(`Interviewer "${payload.name}" updated`);
    setModalOpen(false);
  };

  const handleDelete = async () => {
    if (!deletingInterviewer) return;
    setBusyId(deletingInterviewer.id);
    const res = await interviewerActions.remove(deletingInterviewer.id);
    setBusyId(null);
    if (res.ok) toast.success(`Interviewer "${deletingInterviewer.name}" deleted`);
    else toast.error(res.error);
    setDeletingInterviewer(null);
  };

  const resend = async (p: Interviewer) => {
    setBusyId(p.id);
    const res = await interviewerActions.resendInvite(p.id);
    setBusyId(null);
    if (!res.ok) return toast.error(res.error);
    const d = res.value.delivery;
    if (d?.sent) toast.success(`A new activation link was sent to ${p.email}. Earlier links no longer work.`);
    else toast.warning(`The activation email couldn't be sent${d && !d.sent ? `: ${d.error}` : ""}.`);
  };

  const toggleActive = async (p: Interviewer) => {
    setBusyId(p.id);
    const res = await interviewerActions.update(p.id, { active: p.accountStatus !== "Active" });
    setBusyId(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(p.accountStatus === "Active" ? `${p.name} can no longer sign in.` : `${p.name} can sign in again.`);
  };

  return (
    <>
      <PageHeader
        title="Interviewers"
        description="Interview panel, accounts, skills and workload. New interviewers get an activation email and can sign in once they set a password."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openCreateModal} className="gap-1.5">
              <Plus className="size-4" /> Add interviewer
            </Button>
          </div>
        }
      />

      {/* AI Recommendation Preview Panel */}
      <Panel
        title="Who would be recommended?"
        className="mb-6"
        action={
          <div className="flex items-center gap-2">
            <FilterSelect
              value={jobId}
              onChange={setJobId}
              options={jobs.map((j) => ({ value: j.id, label: j.title }))}
              className="w-52"
            />
          </div>
        }
      >
        <ol className="grid gap-2 md:grid-cols-2">
          {recs.slice(0, 4).map((r, i) => (
            <li key={r.id} className="flex items-start gap-3 rounded-lg border bg-card p-3 shadow-xs">
              <span className="font-mono text-sm text-muted-foreground">#{i + 1}</span>
              <div className="flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {i === 0 && <Sparkles className="size-3.5 text-primary" />} {r.name}
                </p>
                <p className="text-[11px] text-muted-foreground">{r.reasons.join(" · ")}</p>
              </div>
              <span className="font-mono text-lg font-semibold text-primary">{r.score}</span>
            </li>
          ))}
          {recs.length === 0 && <li className="text-sm text-muted-foreground">No active interviewer has the skills for this job yet.</li>}
        </ol>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Score = required-skill coverage (45) + candidate-skill overlap (10) + domain (15) + seniority (15) + weekly load (15). Only activated interviewers with a matching skill are eligible.
        </p>
      </Panel>

      {/* Search and Filters Bar */}
      <div className="mb-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search interviewers by name, email, skills, or title..."
            className="bg-card pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <FilterSelect
            value={deptFilter}
            onChange={setDeptFilter}
            options={opts("All departments", defaultDepartments)}
            className="w-44"
          />
          <FilterSelect value={statusFilter} onChange={setStatusFilter} options={opts("All accounts", STATUS_FILTERS)} className="w-44" />
        </div>
      </div>

      {/* Interviewers Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredInterviewers.map((p) => {
          const thisWeek = weekLoad.get(p.id) ?? 0;
          const counts = p.counts ?? { scheduled: 0, completed: 0, pendingFeedback: 0, total: 0 };
          const util = Math.min(100, Math.round((thisWeek / Math.max(1, p.maxPerWeek)) * 100));
          const status = p.accountStatus ?? "Pending activation";

          return (
            <div
              key={p.id}
              className="group relative flex flex-col justify-between rounded-xl border bg-card p-5 shadow-card transition hover:border-primary/40 hover:shadow-glow"
            >
              <div>
                <div className="flex items-start gap-3">
                  <Initials name={p.name} className="size-11 text-sm shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <Link href={`/hr/interviewers/${p.id}`} className="truncate font-semibold text-foreground hover:underline">
                        {p.name}
                      </Link>
                      <StatusBadge value={status} />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {p.title} · {p.experienceYears}y exp
                    </p>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Mail className="size-3" /> {p.email}
                    </p>
                    {p.phone && (
                      <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Phone className="size-3" /> {p.phone}
                      </p>
                    )}
                    {status === "Pending activation" && p.invite && (
                      <p className={`mt-0.5 text-[11px] ${p.invite.expired || p.invite.delivery === "Failed" ? "text-destructive" : "text-muted-foreground"}`}>
                        {p.invite.delivery === "Failed" ? "Activation email failed to send" : p.invite.expired ? "Activation link expired" : `Invite sent ${p.invite.sentAt}, expires ${p.invite.expiresAt}`}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1">
                  {p.skills.map((s) => (
                    <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-accent-foreground font-medium">
                      {s}
                    </span>
                  ))}
                </div>

                <p className="mt-2 text-[11px] text-muted-foreground">
                  <strong className="text-foreground font-medium">Domains:</strong> {p.domains.join(", ")}
                </p>

                {p.bio && (
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground italic">&ldquo;{p.bio}&rdquo;</p>
                )}

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    ["Scheduled", counts.scheduled],
                    ["Awaiting feedback", counts.pendingFeedback],
                    ["Completed", counts.completed],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/40 py-2">
                      <p className="font-mono text-sm font-semibold">{v}</p>
                      <p className="text-[10px] text-muted-foreground">{k}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                  <span>This week: {thisWeek}/{p.maxPerWeek}</span>
                  <span>{p.availability.length ? `${p.availability.length} published slots` : "Any working hour"}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${util >= 80 ? "bg-warning" : "bg-ai"}`}
                    style={{ width: `${util}%` }}
                  />
                </div>

                {/* Edit & Delete Actions */}
                <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                  {busyId === p.id && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                  {status === "Pending activation" && (
                    <Button size="sm" variant="ghost" disabled={busyId === p.id} onClick={() => resend(p)} className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                      <Send className="size-3.5" /> Resend invite
                    </Button>
                  )}
                  {status !== "Pending activation" && (
                    <Button size="sm" variant="ghost" disabled={busyId === p.id} onClick={() => toggleActive(p)} className="h-8 text-xs text-muted-foreground hover:text-foreground">
                      {status === "Active" ? "Deactivate" : "Reactivate"}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" asChild className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <Link href={`/hr/interviewers/${p.id}`}>
                      <ExternalLink className="size-3.5" /> View
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEditModal(p)}
                    className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeletingInterviewer(p)}
                    className="h-8 gap-1 text-xs text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredInterviewers.length === 0 && (
        <EmptyState text={search ? "No interviewers match your search filter." : "No interviewers found."} />
      )}

      {/* Add / Edit Interviewer Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit interviewer profile" : "Add new interviewer"}</DialogTitle>
            <DialogDescription>
              {editingId
                ? "Update the interviewer's details. The email can only be changed until the account is activated."
                : "The interviewer gets an email with a link to set a password (valid for 72 hours). They can't sign in until then."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name *" error={formErrors.name}>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Priya Sharma"
                />
              </Field>
              <Field label="Email address *" error={formErrors.email}>
                <Input
                  type="email"
                  value={formData.email}
                  disabled={!!editingId && db.interviewers.find((i) => i.id === editingId)?.accountStatus !== "Pending activation"}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="name@company.com"
                />
              </Field>
            </div>

            <Field label="Phone" error={formErrors.phone}>
              <Input type="tel" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} placeholder="+91 98765 43210" maxLength={20} />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Job title *" error={formErrors.title}>
                <Input
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="e.g. Senior Frontend Engineer"
                />
              </Field>
              <Field label="Department">
                <FilterSelect
                  value={formData.department}
                  onChange={(v) => setFormData({ ...formData, department: v })}
                  options={defaultDepartments.map((d) => ({ value: d, label: d }))}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Years of experience" error={formErrors.experienceYears}>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={formData.experienceYears}
                  onChange={(e) => setFormData({ ...formData, experienceYears: Number(e.target.value) })}
                />
              </Field>
              <Field label="Max interviews per week" error={formErrors.maxPerWeek}>
                <Input
                  type="number"
                  min={1}
                  max={40}
                  value={formData.maxPerWeek}
                  onChange={(e) => setFormData({ ...formData, maxPerWeek: Number(e.target.value) })}
                />
              </Field>
            </div>

            <Field label="Primary skills *" error={formErrors.skills}>
              <div className="space-y-2">
                {/* Selected Skills Chips */}
                {formData.skills.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 p-2 rounded-md border bg-muted/30 min-h-[38px]">
                    {formData.skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary border border-primary/20"
                      >
                        {skill}
                        <button
                          type="button"
                          onClick={() => handleRemoveSkill(skill)}
                          className="hover:text-destructive focus:outline-hidden ml-0.5"
                          aria-label={`Remove skill ${skill}`}
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground">
                    No skills added yet. Pick from the dropdown or add custom skills below.
                  </div>
                )}

                {/* Skill Selection Controls */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <FilterSelect
                    value=""
                    onChange={(val) => {
                      if (val) handleAddSkill(val);
                    }}
                    placeholder="Select skill from catalog..."
                    options={availableSkillCatalog
                      .filter((s) => !formData.skills.includes(s))
                      .map((s) => ({ value: s, label: s }))}
                    className="w-full"
                  />
                  <div className="flex gap-1.5">
                    <Input
                      value={customSkillInput}
                      onChange={(e) => setCustomSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddSkill(customSkillInput);
                        }
                      }}
                      placeholder="Add custom skill..."
                      className="text-xs"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleAddSkill(customSkillInput)}
                      disabled={!customSkillInput.trim()}
                      className="shrink-0 text-xs"
                    >
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            </Field>

            <Field label="Domains (comma-separated) *" error={formErrors.domains}>
              <Input
                value={formData.domains}
                onChange={(e) => setFormData({ ...formData, domains: e.target.value })}
                placeholder="Engineering, Frontend, Web Vitals"
              />
            </Field>

            <Field label="Bio & Interview focus">
              <Textarea
                rows={3}
                value={formData.bio}
                onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                placeholder="Short background summary and interview specialisation..."
              />
            </Field>
          </div>

          <DialogFooter className="border-t pt-3">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {editingId ? "Save changes" : "Add and send invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!deletingInterviewer} onOpenChange={(o) => !o && setDeletingInterviewer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-5" /> Delete interviewer?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deletingInterviewer?.name}</strong> and their login account?
              {deletingInterviewer && (() => {
                const c = deletingInterviewer.counts;
                if (c && c.scheduled + c.pendingFeedback > 0) {
                  return (
                    <span className="mt-2 block rounded-md bg-destructive/15 p-2.5 text-xs text-destructive font-medium border border-destructive/30">
                      Can&apos;t delete: {c.scheduled} scheduled and {c.pendingFeedback} awaiting-feedback interview(s). Reschedule them with another interviewer or cancel them first.
                    </span>
                  );
                }
                if (c && c.total > 0) {
                  return (
                    <span className="mt-2 block rounded-md bg-destructive/15 p-2.5 text-xs text-destructive font-medium border border-destructive/30">
                      Can&apos;t delete: this interviewer has past interviews and feedback that are kept for the record. Deactivate the account instead.
                    </span>
                  );
                }
                return <span className="mt-2 block text-xs text-muted-foreground">They have no interviews, so nothing else is affected.</span>;
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={Boolean(deletingInterviewer?.counts && deletingInterviewer.counts.total > 0) || busyId !== null}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete interviewer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}