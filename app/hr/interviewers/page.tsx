"use client";

import { DEFAULT_DEPARTMENT, DEPARTMENT_NAMES } from "@/lib/departments";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertCircle,
  Clock,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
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
import { EmptyState, Field, FilterSelect, Initials, opts, PageHeader, Panel, SimBadge } from "@/components/ui-kit";
import { useDb } from "@/lib/mock/store";
import { recommendInterviewers } from "@/lib/mock/logic";
import type { Interview } from "@/lib/mock/types";
import { api, errorMessage } from "@/lib/api-client";
import type { InterviewerDTO } from "@/lib/server/services/interviewers";

type Interviewer = InterviewerDTO;
type InviteResult = { sent: true } | { sent: false; error: string };

const accountBadge: Record<Interviewer["account"]["status"], string> = {
  Active: "bg-success/10 text-success",
  "Pending activation": "bg-primary/10 text-primary",
  "Invite expired": "bg-warning/15 text-warning-foreground",
  Disabled: "bg-muted text-muted-foreground",
  "No account": "bg-muted text-muted-foreground",
};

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

const defaultSlots = [
  "Mon-10:00",
  "Mon-11:00",
  "Tue-14:00",
  "Tue-15:00",
  "Wed-10:00",
  "Thu-14:00",
  "Fri-11:00",
];

const WEEKLY_LOAD_BASELINE = 5;

interface InterviewerFormData {
  name: string;
  email: string;
  title: string;
  department: string;
  experienceYears: number | "";
  skills: string[];
  domains: string;
  bio: string;
  availability?: string[];
}

const emptyForm: InterviewerFormData = {
  name: "",
  email: "",
  title: "",
  department: DEFAULT_DEPARTMENT,
  experienceYears: "",
  skills: [],
  domains: "",
  bio: "",
  availability: defaultSlots,
};

export default function InterviewersPage() {
  const db = useDb();
  const jobs = db.jobs.filter((j) => j.status === "Active");
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [interviewers, setInterviewers] = useState<Interviewer[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setInterviewers(await api<Interviewer[]>("/api/interviewers"));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<InterviewerFormData>(emptyForm);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [customSkillInput, setCustomSkillInput] = useState("");

  // Delete dialog state
  const [deletingInterviewer, setDeletingInterviewer] = useState<Interviewer | null>(null);

  // Jobs load asynchronously, so fall back to the first active job until one is picked.
  const job = db.jobs.find((j) => j.id === jobId) ?? jobs[0];
  // Scheduled interviews from the database, in the shape the recommendation scorer reads (weekly load).
  const scheduled = useMemo(
    () => interviewers.flatMap((iv) => iv.scheduledDates.map((date) => ({ interviewerId: iv.id, status: "Scheduled", date }))) as unknown as Interview[],
    [interviewers]
  );
  // Weekly capacity isn't captured yet, so the scorer's weekly-load part uses a fixed baseline.
  const recs = job ? recommendInterviewers(job, interviewers.map((iv) => ({ ...iv, maxPerWeek: WEEKLY_LOAD_BASELINE })), scheduled) : [];

  // Filter interviewers
  const filteredInterviewers = interviewers.filter((p) => {
    const matchDept = deptFilter === "all" || p.department === deptFilter;
    const matchSearch =
      search.trim() === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.title.toLowerCase().includes(search.toLowerCase()) ||
      p.email.toLowerCase().includes(search.toLowerCase()) ||
      p.skills.some((s) => s.toLowerCase().includes(search.toLowerCase())) ||
      p.domains.some((d) => d.toLowerCase().includes(search.toLowerCase()));
    return matchDept && matchSearch;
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
      title: iv.title,
      department: iv.department,
      experienceYears: iv.experienceYears,
      skills: [...iv.skills],
      domains: iv.domains.join(", "),
      bio: iv.bio,
      availability: iv.availability,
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
    if (!formData.email.trim() || !formData.email.includes("@")) {
      errors.email = "Valid email address is required";
    }
    if (!formData.title.trim()) errors.title = "Job title is required";
    if (formData.experienceYears !== "" && Number(formData.experienceYears) < 0) errors.experienceYears = "Experience cannot be negative";
    if (formData.skills.length === 0) errors.skills = "At least one skill is required";
    if (!formData.domains.trim()) errors.domains = "At least one domain is required";

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const inviteToast = (name: string, email: string, invite: InviteResult) => {
    if (invite.sent) toast.success(`Activation email sent to ${email}`);
    else toast.error(`${name} was added, but the activation email failed: ${invite.error} Use "Resend invite" to try again.`);
  };

  const handleSave = async () => {
    if (!validateForm()) {
      toast.error("Please fill in all required fields");
      return;
    }

    const payload = {
      name: formData.name.trim(),
      email: formData.email.trim(),
      title: formData.title.trim(),
      department: formData.department,
      experienceYears: formData.experienceYears === "" ? 0 : Number(formData.experienceYears),
      skills: formData.skills,
      domains: formData.domains
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean),
      bio: formData.bio.trim(),
      availability: formData.availability && formData.availability.length > 0 ? formData.availability : defaultSlots,
    };

    setSaving(true);
    try {
      if (editingId) {
        await api(`/api/interviewers/${editingId}`, { method: "PATCH", body: payload });
        toast.success(`Interviewer "${payload.name}" updated successfully`);
      } else {
        const r = await api<{ interviewer: Interviewer; invite: InviteResult }>("/api/interviewers", { body: payload });
        toast.success(`Interviewer "${r.interviewer.name}" added to panel`);
        inviteToast(r.interviewer.name, r.interviewer.email, r.invite);
      }
      setModalOpen(false);
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleResendInvite = async (iv: Interviewer) => {
    setResendingId(iv.id);
    try {
      const r = await api<{ interviewer: Interviewer; invite: InviteResult }>(`/api/interviewers/${iv.id}/resend-invite`, { method: "POST" });
      inviteToast(iv.name, iv.email, r.invite);
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setResendingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deletingInterviewer) return;
    const iv = deletingInterviewer;
    setDeletingInterviewer(null);
    try {
      await api(`/api/interviewers/${iv.id}`, { method: "DELETE" });
      toast.success(`Interviewer "${iv.name}" removed`);
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      <PageHeader
        title="Interviewers"
        description="Interview panel, technical skills, published availability, and workload. Recommendations are used automatically when scheduling."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" className="gap-1.5">
              <Link href="/hr/meeting-providers">
                <Settings2 className="size-4" /> Meeting Provider Settings
              </Link>
            </Button>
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
            <SimBadge />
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
            <li key={r.interviewer.id} className="flex items-start gap-3 rounded-lg border bg-card p-3 shadow-xs">
              <span className="font-mono text-sm text-muted-foreground">#{i + 1}</span>
              <div className="flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {i === 0 && <Sparkles className="size-3.5 text-primary" />} {r.interviewer.name}
                </p>
                <p className="text-[11px] text-muted-foreground">{r.reasons.join(" · ")}</p>
              </div>
              <span className="font-mono text-lg font-semibold text-primary">{r.score}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Score = skill overlap (50) + domain (20) + experience (10) + availability & weekly load (20).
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
        </div>
      </div>

      {/* Interviewers Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredInterviewers.map((p) => {
          const { upcoming, overdue, feedback } = p.stats;
          const status = p.account.status;

          return (
            <div
              key={p.id}
              className="group relative flex flex-col justify-between rounded-xl border bg-card p-5 shadow-card transition hover:border-primary/40 hover:shadow-glow"
            >
              <div>
                <div className="flex items-start gap-3">
                  <Initials name={p.name} className="size-11 text-sm shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {p.title} · {p.experienceYears}y exp
                    </p>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Mail className="size-3" /> {p.email}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${accountBadge[status]}`}>
                        {status === "Active" ? <UserCheck className="size-3" /> : <Clock className="size-3" />} {status}
                      </span>
                      {status !== "Active" && p.account.invitedAt && <span>Invited {p.account.invitedAt}</span>}
                    </p>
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
                    ["Upcoming", upcoming],
                    ["Overdue", overdue],
                    ["Feedback", feedback],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/40 py-2">
                      <p className="font-mono text-sm font-semibold">{v}</p>
                      <p className="text-[10px] text-muted-foreground">{k}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="flex items-center justify-end text-[11px] text-muted-foreground">
                  <span>{p.availability.length} published slots</span>
                </div>

                {/* Edit & Delete Actions */}
                <div className="mt-3 flex items-center justify-end gap-1.5">
                  {status !== "Active" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={resendingId === p.id}
                      onClick={() => handleResendInvite(p)}
                      className="mr-auto h-8 gap-1 text-xs text-primary"
                    >
                      {resendingId === p.id ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Resend invite
                    </Button>
                  )}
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

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading interviewers…
        </p>
      ) : (
        filteredInterviewers.length === 0 && (
          <EmptyState text={search ? "No interviewers match your search filter." : "No interviewers yet. Add one to send their activation invite."} />
        )
      )}

      {/* Add / Edit Interviewer Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit interviewer profile" : "Add new interviewer"}</DialogTitle>
            <DialogDescription>
              {editingId
                ? "Configure interviewer details, domain expertise, skill strengths, and weekly capacity."
                : "An activation email is sent to this address so the interviewer can create their password and sign in."}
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
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="priya@talentflow.demo"
                />
              </Field>
            </div>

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
                  onChange={(e) => setFormData({ ...formData, experienceYears: e.target.value === "" ? "" : Number(e.target.value) })}
                  placeholder="e.g. 5"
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
              {editingId ? "Save changes" : "Add & send invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!deletingInterviewer} onOpenChange={(o) => !o && setDeletingInterviewer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-5" /> Remove interviewer from panel?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove <strong>{deletingInterviewer?.name}</strong> from the active interviewer panel?
              {deletingInterviewer && (() => {
                const pending = deletingInterviewer.stats.upcoming + deletingInterviewer.stats.overdue;
                if (pending > 0) {
                  return (
                    <span className="mt-2 block rounded-md bg-destructive/15 p-2.5 text-xs text-destructive font-medium border border-destructive/30">
                      Cannot delete: {pending} scheduled or pending interview(s) are currently assigned to this interviewer. Please reassign or complete them before deleting.
                    </span>
                  );
                }
                return (
                  <span className="mt-2 block text-xs text-muted-foreground">
                    This will remove their profile, their sign-in account and their availability slots from the scheduling recommendations.
                  </span>
                );
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={Boolean(deletingInterviewer && deletingInterviewer.stats.upcoming + deletingInterviewer.stats.overdue > 0)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove interviewer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}