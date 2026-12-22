import { notFound } from "next/navigation";
import { WorkspaceView } from "@/components/chat";
import { getDb } from "@/server/db/client";
import { listModels } from "@/server/db/models";
import { getProjectDetail } from "@/server/db/projects";
import {
  getDefaultModelId,
  getGatewayConfig,
  getGeneralSettings,
} from "@/server/db/settings";

export const dynamic = "force-dynamic";

interface ProjectPageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { id } = await params;
  const db = getDb();
  const detail = getProjectDetail(db, id);

  if (!detail) {
    notFound();
  }

  const gateway = getGatewayConfig(db);
  const gatewayConfigured = Boolean(gateway.baseUrl);
  const initialModels = gatewayConfigured ? listModels(db) : [];
  const initialDefaultModelId = getDefaultModelId(db);
  const generalSettings = getGeneralSettings(db);

  const tokenStats = detail.tokenStats ?? {
    totalTokens: detail.totalTokens,
    tokensIn: detail.totalTokens,
    tokensOut: 0,
    estimated: false,
    costEstimate: null,
  };

  return (
    <WorkspaceView
      initialProject={detail.project}
      initialMessages={detail.messages}
      initialTokenStats={tokenStats}
      gatewayConfigured={gatewayConfigured}
      initialModels={initialModels}
      initialDefaultModelId={initialDefaultModelId}
      initialFrameCount={generalSettings.frameCount}
      initialSpeechLang={generalSettings.speechLang}
      initialTranscriptionModel={generalSettings.transcriptionModel}
      initialShowCost={generalSettings.showCost}
    />
  );
}
