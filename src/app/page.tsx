import { AppShell } from "@/components/sidebar/app-shell";
import { STRINGS } from "@/lib/strings";

export default function HomePage() {
  return (
    <AppShell>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex w-full max-w-prompt flex-col items-center gap-6">
          <h1 className="text-center text-greeting-sm font-semibold tracking-tight text-text sm:text-greeting">
            {STRINGS.home.greeting}
          </h1>
          <div className="flex min-h-28 w-full flex-col justify-between rounded-xl border border-border-strong bg-surface p-4 shadow-prompt">
            <p className="text-base text-text-muted">
              {STRINGS.home.placeholder}
            </p>
            <p className="text-xs text-text-muted">
              {STRINGS.home.baseLayoutHint}
            </p>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
