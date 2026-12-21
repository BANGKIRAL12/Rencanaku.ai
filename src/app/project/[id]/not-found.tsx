import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { AppShell } from "@/components/sidebar/app-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { STRINGS } from "@/lib/strings";

export default function ProjectNotFound() {
  return (
    <AppShell>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="sr-only">{STRINGS.project.notFoundTitle}</h1>
        <EmptyState
          icon={<FolderOpen className="size-8" strokeWidth={1.5} />}
          title={STRINGS.project.notFoundTitle}
          description={STRINGS.project.notFoundDescription}
          action={
            <Button variant="primary" asChild>
              <Link href="/">{STRINGS.project.backToHome}</Link>
            </Button>
          }
        />
      </main>
    </AppShell>
  );
}
