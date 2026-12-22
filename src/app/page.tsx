import { HomePromptSection } from "@/components/prompt-box/home-prompt-section";
import { AppShell } from "@/components/sidebar/app-shell";
import { getDb } from "@/server/db/client";
import { listModels } from "@/server/db/models";
import {
  getDefaultModelId,
  getGatewayConfig,
  getGeneralSettings,
} from "@/server/db/settings";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const db = getDb();
  const gateway = getGatewayConfig(db);
  const gatewayConfigured = Boolean(gateway.baseUrl);
  const initialModels = gatewayConfigured ? listModels(db) : [];
  const initialDefaultModelId = getDefaultModelId(db);
  const generalSettings = getGeneralSettings(db);

  return (
    <AppShell>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <HomePromptSection
          gatewayConfigured={gatewayConfigured}
          initialModels={initialModels}
          initialDefaultModelId={initialDefaultModelId}
          initialFrameCount={generalSettings.frameCount}
          initialSpeechLang={generalSettings.speechLang}
          initialTranscriptionModel={generalSettings.transcriptionModel}
        />
      </main>
    </AppShell>
  );
}
