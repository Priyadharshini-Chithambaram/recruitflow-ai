"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { termKey, tidyTerm } from "@/lib/departments";
import { cn } from "@/lib/utils";

export type OptionGroup = { heading: string; items: string[] };

/**
 * Searchable multi-select over grouped options (e.g. "Recommended for X" / "Other skills"). Selected
 * values show as removable chips; the list stays open while picking several; a term that doesn't exist
 * yet can be created. Duplicates are refused case-insensitively.
 */
export function CatalogMultiSelect({
  value,
  onChange,
  groups,
  placeholder,
  searchPlaceholder = "Search…",
  createLabel = "Create",
  loading,
  invalid,
  id,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  groups: OptionGroup[];
  placeholder: string;
  searchPlaceholder?: string;
  createLabel?: string;
  loading?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const selected = new Set(value.map(termKey));
  const known = new Set(groups.flatMap((g) => g.items).map(termKey));
  const typed = tidyTerm(search);
  const canCreate = !!typed && typed.length <= 60 && !known.has(termKey(typed)) && !selected.has(termKey(typed));

  const toggle = (term: string) => {
    const k = termKey(term);
    onChange(selected.has(k) ? value.filter((v) => termKey(v) !== k) : [...value, tidyTerm(term)]);
  };
  const remove = (term: string) => onChange(value.filter((v) => v !== term));

  return (
    <div className="space-y-1.5">
      <Popover open={open} onOpenChange={(o) => (setOpen(o), !o && setSearch(""))}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            className={cn("h-auto min-h-9 w-full justify-between px-2 py-1.5 font-normal", invalid && "border-destructive")}
          >
            <span className="flex flex-1 flex-wrap gap-1 text-left">
              {value.length === 0 && <span className="px-1 text-sm text-muted-foreground">{placeholder}</span>}
              {value.map((v) => (
                <span key={v} className="inline-flex items-center gap-1 rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  {v}
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Remove ${v}`}
                    className="rounded hover:text-destructive"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => (e.stopPropagation(), remove(v))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") (e.preventDefault(), e.stopPropagation(), remove(v));
                    }}
                  >
                    <X className="size-3" />
                  </span>
                </span>
              ))}
            </span>
            {loading ? <Loader2 className="size-4 shrink-0 animate-spin opacity-60" /> : <ChevronsUpDown className="size-4 shrink-0 opacity-50" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={setSearch} />
            <CommandList className="max-h-72">
              <CommandEmpty>{typed ? "No match." : "Nothing to choose from yet."}</CommandEmpty>
              {canCreate && (
                <CommandGroup>
                  <CommandItem value={`create ${typed}`} onSelect={() => (toggle(typed), setSearch(""))}>
                    <Plus className="size-4" /> {createLabel} “{typed}”
                  </CommandItem>
                </CommandGroup>
              )}
              {groups
                .filter((g) => g.items.length)
                .map((g, i) => (
                  <div key={g.heading}>
                    {i > 0 && <CommandSeparator />}
                    <CommandGroup heading={g.heading}>
                      {g.items.map((item) => (
                        <CommandItem key={item} value={item} onSelect={() => toggle(item)}>
                          <Check className={cn("size-4", selected.has(termKey(item)) ? "opacity-100 text-primary" : "opacity-0")} />
                          {item}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </div>
                ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Searchable single-select (e.g. the department). */
export function SearchableSelect({ value, onChange, options, placeholder, invalid, id }: { value: string; onChange: (v: string) => void; options: string[]; placeholder: string; invalid?: boolean; id?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-invalid={invalid || undefined} className={cn("w-full justify-between font-normal", invalid && "border-destructive")}>
          <span className={cn("truncate", !value && "text-muted-foreground")}>{value || placeholder}</span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search departments…" />
          <CommandList>
            <CommandEmpty>No department found.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem key={o} value={o} onSelect={() => (onChange(o), setOpen(false))}>
                  <Check className={cn("size-4", o === value ? "opacity-100 text-primary" : "opacity-0")} />
                  {o}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
