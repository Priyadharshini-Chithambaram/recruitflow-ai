import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/ui-kit";

export function ComingSoon({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} description="This workspace is part of the next build phase." />
      <div className="relative overflow-hidden rounded-2xl border bg-card p-10 text-center shadow-card sm:p-16">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-ai shadow-glow">
          <Sparkles className="size-6 text-primary-foreground" />
        </div>
        <h2 className="mt-6 text-lg font-semibold">{title} is on the way</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          The navigation and data are ready — this page will be designed in an upcoming phase.
        </p>
      </div>
    </>
  );
}
