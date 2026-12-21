import { SettingsView } from "@/components/settings/settings-view";
import { AppShell } from "@/components/sidebar/app-shell";
import { STRINGS } from "@/lib/strings";

export default function SettingsPage() {
  return (
    <AppShell>
      <main className="flex flex-1 flex-col items-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex w-full max-w-settings flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight text-text">
              {STRINGS.settings.title}
            </h1>
            <p className="text-sm text-text-muted">
              {STRINGS.settings.subtitle}
            </p>
          </div>

          <SettingsView />
        </div>
      </main>
    </AppShell>
  );
}
