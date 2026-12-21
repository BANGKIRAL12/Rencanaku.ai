import { AppShell } from "@/components/sidebar/app-shell";
import { STRINGS } from "@/lib/strings";

const SETTINGS_SECTIONS = [
  STRINGS.settings.sections.gateway,
  STRINGS.settings.sections.model,
  STRINGS.settings.sections.search,
  STRINGS.settings.sections.general,
  STRINGS.settings.sections.security,
  STRINGS.settings.sections.backup,
] as const;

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

          <div className="flex flex-col gap-6">
            {SETTINGS_SECTIONS.map((section) => (
              <section
                key={section.title}
                className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 md:p-6"
              >
                <h2 className="text-xl font-semibold text-text">
                  {section.title}
                </h2>
                <p className="text-sm text-text-muted">{section.description}</p>
                <p className="text-xs text-text-muted">
                  {STRINGS.settings.sectionPending}
                </p>
              </section>
            ))}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
