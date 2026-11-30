"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const SKILL_CATALOG = [
  "React", "TypeScript", "JavaScript", "Redux", "CSS", "Next.js", "Testing", "GraphQL",
  "Node.js", "Express", "PostgreSQL", "REST APIs", "Docker", "AWS", "MongoDB", "Redis", "Kubernetes", "Terraform", "CI/CD", "Python", "Java", "System Design",
  "Figma", "Design Systems", "Prototyping", "User Research", "UI/UX", "UX Writing",
  "Onboarding", "Talent Sourcing", "ATS", "HR Operations", "Payroll", "HRIS", "Interviewing",
  "SQL", "Jira", "Tableau", "Requirements Analysis", "Stakeholder Management",
];

export function SkillPicker({
  value,
  onChange,
  exclude = [],
  placeholder = "Add a skill",
  suggestions: pool = SKILL_CATALOG,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  exclude?: string[];
  placeholder?: string;
  /** suggested skills, e.g. for the selected department */
  suggestions?: string[];
}) {
  const [text, setText] = useState("");
  const add = (s: string) => {
    const v = s.trim();
    if (!v || value.some((x) => x.toLowerCase() === v.toLowerCase())) return;
    onChange([...value, v]);
    setText("");
  };
  const suggestions = pool.filter((s) => !value.includes(s) && !exclude.includes(s) && (!text || s.toLowerCase().includes(text.toLowerCase()))).slice(0, 12);
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap gap-1.5 rounded-lg border bg-card p-1.5">
        {value.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">
            {s}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== s))} aria-label={`Remove ${s}`} className="rounded hover:bg-background/60">
              <X className="size-3" />
            </button>
          </span>
        ))}
        {!value.length && <span className="px-1 py-0.5 text-xs text-muted-foreground">No skills selected</span>}
      </div>
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(text);
            }
          }}
          placeholder={placeholder}
          className="h-8 text-sm"
        />
        <Button type="button" size="sm" variant="outline" onClick={() => add(text)} disabled={!text.trim()}>
          <Plus className="size-3.5" /> Add
        </Button>
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions.map((s) => (
            <button type="button" key={s} onClick={() => add(s)} className={cn("rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground transition hover:border-primary/40 hover:text-foreground")}>
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
