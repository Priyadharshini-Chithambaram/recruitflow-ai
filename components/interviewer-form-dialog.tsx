"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui-kit";
import { CatalogMultiSelect, SearchableSelect } from "@/components/catalog-multi-select";
import { api } from "@/lib/api-client";
import { swapAutoDomains, termKey } from "@/lib/departments";
import { interviewerActions } from "@/lib/mock/store";
import type { Interviewer } from "@/lib/mock/types";
import { interviewerCreateSchema } from "@/lib/validation/interviewer";
import { cn } from "@/lib/utils";

export type InterviewerCatalogue = {
  department: string | null;
  departments: string[];
  skills: { recommended: string[]; other: string[] };
  domains: { suggested: string[]; related: string[]; other: string[] };
};

/**
 * Catalogue for a department. Only the response to the latest request is applied, so switching
 * departments quickly can't leave older recommendations (or auto-selected domains) on screen.
 */
function useCatalogue(department: string, enabled: boolean, onLoaded: (c: InterviewerCatalogue, forDepartment: string) => void) {
  const [data, setData] = useState<InterviewerCatalogue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const cb = useRef(onLoaded);
  cb.current = onLoaded;
  useEffect(() => {
    if (!enabled) return;
    const n = ++seq.current;
    setLoading(true);
    api<InterviewerCatalogue>(`/api/interviewers/catalogue${department ? `?department=${encodeURIComponent(department)}` : ""}`)
      .then((c) => {
        if (n !== seq.current) return;
        setData(c);
        setError(null);
        cb.current(c, department);
      })
      .catch((e) => n === seq.current && setError(e instanceof Error ? e.message : "Couldn't load skill suggestions."))
      .finally(() => n === seq.current && setLoading(false));
  }, [department, enabled]);
  return { data, loading, error };
}

type Form = { name: string; email: string; department: string; title: string; experienceYears: string; skills: string[]; domains: string[]; phone: string; maxPerWeek: string; canApproveJobs: boolean };
const blank: Form = { name: "", email: "", department: "", title: "", experienceYears: "", skills: [], domains: [], phone: "", maxPerWeek: "5", canApproveJobs: false };

const fromInterviewer = (iv: Interviewer): Form => ({
  name: iv.name,
  email: iv.email,
  department: iv.department,
  title: iv.title,
  experienceYears: String(iv.experienceYears),
  skills: [...iv.skills],
  domains: [...iv.domains],
  phone: iv.phone ?? "",
  maxPerWeek: String(iv.maxPerWeek),
  canApproveJobs: !!iv.canApproveJobs,
});


export function InterviewerFormDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (o: boolean) => void; editing: Interviewer | null }) {
  const [form, setForm] = useState<Form>(blank);
  /** domains that were selected automatically for the current department (not typed or picked by HR) */
  const [autoDomains, setAutoDomains] = useState<string[]>([]);
  /** department HR picked in this session; until then an edited profile's saved domains are left alone */
  const [deptTouched, setDeptTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(editing ? fromInterviewer(editing) : blank);
    setAutoDomains([]);
    setDeptTouched(false);
    setErrors({});
    setAdvanced(false);
  }, [open, editing]);

  const formRef = useRef(form);
  formRef.current = form;
  const autoRef = useRef(autoDomains);
  autoRef.current = autoDomains;
  const touchedRef = useRef(deptTouched);
  touchedRef.current = deptTouched;

  const cat = useCatalogue(form.department, open, (c, forDept) => {
    // Apply suggestions only for an explicit department change, and only if it is still the selected one.
    if (!touchedRef.current || formRef.current.department !== forDept) return;
    const next = swapAutoDomains(formRef.current.domains, autoRef.current, c.domains.suggested);
    setForm((f) => ({ ...f, domains: next.domains }));
    setAutoDomains(next.auto);
  });

  const clear = (k: string) => errors[k] && setErrors((e) => Object.fromEntries(Object.entries(e).filter(([x]) => x !== k)));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => (setForm((f) => ({ ...f, [k]: v })), clear(k));

  const setDomains = (v: string[]) => {
    set("domains", v);
    const keep = new Set(v.map(termKey));
    setAutoDomains((a) => a.filter((d) => keep.has(termKey(d))));
  };

  const emailLocked = !!editing && editing.accountStatus !== "Pending activation";
  const deptName = cat.data?.department ?? form.department;
  const departments = cat.data?.departments ?? [];
  const departmentOptions = form.department && !departments.includes(form.department) ? [form.department, ...departments] : departments;

  const skillGroups = cat.data
    ? cat.data.skills.recommended.length
      ? [
          { heading: `Recommended for ${deptName}`, items: cat.data.skills.recommended },
          { heading: "Other skills", items: cat.data.skills.other },
        ]
      : [{ heading: "All skills", items: cat.data.skills.other }]
    : [];
  const domainGroups = cat.data
    ? [
        { heading: `Suggested for ${deptName}`, items: cat.data.domains.suggested },
        { heading: `Related to ${deptName}`, items: cat.data.domains.related },
        { heading: "Other domains", items: cat.data.domains.other },
      ]
    : [];

  const save = async () => {
    const parsed = interviewerCreateSchema.safeParse({
      name: form.name,
      email: form.email,
      department: form.department,
      title: form.title,
      experienceYears: form.experienceYears.trim() === "" ? undefined : form.experienceYears,
      skills: form.skills,
      domains: form.domains,
      phone: form.phone,
      maxPerWeek: form.maxPerWeek.trim() === "" ? undefined : form.maxPerWeek,
      // the bio is edited on the profile; a new interviewer starts without one
      bio: "",
      canApproveJobs: form.canApproveJobs,
    });
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0] ?? "form");
        if (!e[k]) e[k] = k === "experienceYears" && form.experienceYears.trim() === "" ? "Enter the years of experience." : k === "department" ? "Choose a department." : i.message;
      }
      setErrors(e);
      if (e.phone || e.maxPerWeek) setAdvanced(true);
      toast.error("Please fix the highlighted fields.");
      return;
    }
    const v = parsed.data;
    setSaving(true);
    const res = editing
      ? // bio isn't on this form, so it's left out and stays as saved
        await interviewerActions.update(editing.id, { name: v.name, ...(!emailLocked && { email: v.email }), department: v.department, title: v.title, experienceYears: v.experienceYears, skills: v.skills, domains: v.domains, phone: v.phone, maxPerWeek: v.maxPerWeek, canApproveJobs: v.canApproveJobs })
      : await interviewerActions.create(v);
    setSaving(false);
    if (!res.ok) return void toast.error(res.error);
    const d = res.value.delivery;
    if (!editing) {
      if (d?.sent) toast.success(`${v.name} added. An activation link was emailed to ${v.email} (valid for 72 hours).`);
      else toast.warning(`${v.name} added, but the activation email couldn't be sent${d && !d.sent ? `: ${d.error}` : ""}. Use "Resend invite" once email is working.`);
    } else if (d) {
      (d.sent ? toast.success : toast.warning)(d.sent ? `Saved. A new activation link was sent to ${v.email}; the old link no longer works.` : `Saved, but the new activation email couldn't be sent: ${d.error}`);
    } else toast.success(`Interviewer "${v.name}" updated`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit interviewer profile" : "Add new interviewer"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Update the interviewer's details. The email can only be changed until the account is activated."
              : "The interviewer gets an email with a link to set a password (valid for 72 hours). They can't sign in until then."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Basic information</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name *" error={errors.name}>
                <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Priya Sharma" aria-invalid={!!errors.name || undefined} />
              </Field>
              <Field label="Email address *" error={errors.email}>
                <Input type="email" value={form.email} disabled={emailLocked} onChange={(e) => set("email", e.target.value)} placeholder="name@company.com" aria-invalid={!!errors.email || undefined} />
              </Field>
              <Field label="Department *" error={errors.department}>
                <SearchableSelect
                  value={form.department}
                  options={departmentOptions}
                  placeholder={cat.loading && !departments.length ? "Loading…" : "Select a department"}
                  invalid={!!errors.department}
                  onChange={(d) => {
                    if (d === form.department) return;
                    setDeptTouched(true);
                    set("department", d);
                  }}
                />
              </Field>
              <Field label="Job title *" error={errors.title}>
                <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Senior Backend Developer" aria-invalid={!!errors.title || undefined} />
              </Field>
              <Field label="Years of experience *" error={errors.experienceYears}>
                <Input type="number" inputMode="numeric" min={0} max={50} step={1} value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} placeholder="e.g. 6" aria-invalid={!!errors.experienceYears || undefined} />
              </Field>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Professional expertise</h3>
            {cat.error && <p className="text-xs text-destructive">{cat.error} You can still type skills and domains to add them.</p>}
            <Field label="Primary skills *" error={errors.skills} hint="Skills are recommended based on the selected department. You can also select skills from other departments.">
              <CatalogMultiSelect
                value={form.skills}
                onChange={(v) => set("skills", v)}
                groups={skillGroups}
                loading={cat.loading}
                invalid={!!errors.skills}
                placeholder="Select skills"
                searchPlaceholder="Search all skills…"
                createLabel="Add skill"
              />
            </Field>
            <Field label="Domains *" error={errors.domains} hint="Domains are suggested based on the selected department. You can add or remove domains as needed.">
              <CatalogMultiSelect
                value={form.domains}
                onChange={setDomains}
                groups={domainGroups}
                loading={cat.loading}
                invalid={!!errors.domains}
                placeholder={form.department ? "Select domains" : "Select a department to get suggestions"}
                searchPlaceholder="Search domains…"
                createLabel="Add domain"
              />
            </Field>
          </section>

          <section className="rounded-lg border">
            <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium" aria-expanded={advanced} onClick={() => setAdvanced((a) => !a)}>
              <span>
                Advanced settings <span className="font-normal text-muted-foreground">· phone, weekly interview limit, job approvals</span>
              </span>
              <ChevronDown className={cn("size-4 transition-transform", advanced && "rotate-180")} />
            </button>
            {advanced && (
              <div className="grid gap-3 border-t px-3 py-3 sm:grid-cols-2">
                <Field label="Phone number" error={errors.phone}>
                  <Input type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210" maxLength={30} />
                </Field>
                <Field label="Max interviews per week" error={errors.maxPerWeek}>
                  <Input type="number" inputMode="numeric" min={1} max={40} value={form.maxPerWeek} onChange={(e) => set("maxPerWeek", e.target.value)} />
                </Field>
                <div className="flex items-start gap-2 sm:col-span-2">
                  <Checkbox id="can-approve-jobs" checked={form.canApproveJobs} onCheckedChange={(c) => set("canApproveJobs", c === true)} className="mt-0.5" />
                  <label htmlFor="can-approve-jobs" className="text-sm">
                    <span className="font-medium">Can approve jobs</span>
                    <span className="block text-xs text-muted-foreground">
                      HR can send {form.department ? `${form.department} ` : ""}job postings to this person for approval. Jobs go live only after approval.
                    </span>
                  </label>
                </div>
              </div>
            )}
          </section>
        </div>

        <DialogFooter className="border-t pt-3">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {editing ? "Save changes" : "Create & send invitation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
