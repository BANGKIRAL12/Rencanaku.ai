"use client";

import * as React from "react";
import { ArrowDown, MessageSquare } from "lucide-react";
import {
  FeatureChecklistCard,
  FeatureChecklistSkeleton,
  FeatureFinalCard,
  FeatureFinalSkeleton,
  StackConfirmCard,
  StackConfirmSkeleton,
  StackWizardCard,
  StackWizardSkeleton,
} from "@/components/cards";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  parseFeatureCardPayload,
  parseFeatureCardState,
  parseFeatureFinalPayload,
  parseFeatureFinalState,
} from "@/types/features";
import {
  parseStackConfirmPayload,
  parseStackConfirmState,
  parseStackWizardPayload,
  parseStackWizardState,
} from "@/types/stack";
import type { ChatMessageAttachment, ProjectStage } from "@/types/project";
import { MessageView } from "./message-view";

export interface ThreadMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  kind?: "text" | "card";
  cardType?: string | null;
  payloadJson?: string | null;
  stateJson?: string | null;
  superseded?: boolean;
  stageAnchor?: ProjectStage | null;
  isStreaming?: boolean;
  interrupted?: boolean;
  error?: { code: string; message: string } | null;
  attachments?: ChatMessageAttachment[];
}

export interface StageScrollRequest {
  stage: ProjectStage;
  nonce: number;
}

export interface ChatThreadProps {
  projectId?: string;
  messages: ThreadMessageItem[];
  isStreaming: boolean;
  liveAnnouncement: string;
  showProceedButton?: boolean;
  proceedLoading?: boolean;
  showFeatureSkeleton?: boolean;
  showFeatureFinalSkeleton?: boolean;
  showStackSkeleton?: boolean;
  showStackConfirmSkeleton?: boolean;
  progressLabel?: string | null;
  onProceedToFeatures?: () => void;
  onFeatureSubmitted?: (
    messageId: string,
    selectedCount: number
  ) => void | Promise<void>;
  onFeaturesConfirmed?: (
    messageId: string,
    totalSelected: number
  ) => void | Promise<void>;
  onStackSubmitted?: (
    messageId: string,
    answerCount: number
  ) => void | Promise<void>;
  onStackApproved?: (
    messageId: string,
    itemCount: number
  ) => void | Promise<void>;
  onRetryStackVerification?: (messageId: string) => void | Promise<void>;
  onContinuedUnverifiedStack?: (messageId: string) => void | Promise<void>;
  onRequestFeatureEdit?: () => void;
  onUnauthorized?: () => void;
  scrollRequest?: StageScrollRequest | null;
  onRetry?: () => void;
  className?: string;
}

const NEAR_BOTTOM_THRESHOLD_PX = 120;

export function ChatThread({
  projectId,
  messages,
  isStreaming,
  liveAnnouncement,
  showProceedButton = false,
  proceedLoading = false,
  showFeatureSkeleton = false,
  showFeatureFinalSkeleton = false,
  showStackSkeleton = false,
  showStackConfirmSkeleton = false,
  progressLabel = null,
  onProceedToFeatures,
  onFeatureSubmitted,
  onFeaturesConfirmed,
  onStackSubmitted,
  onStackApproved,
  onRetryStackVerification,
  onContinuedUnverifiedStack,
  onRequestFeatureEdit,
  onUnauthorized,
  scrollRequest = null,
  onRetry,
  className,
}: ChatThreadProps) {
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const autoScrollEnabledRef = React.useRef(true);
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);

  const checkNearBottom = React.useCallback((el: HTMLDivElement): boolean => {
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distance <= NEAR_BOTTOM_THRESHOLD_PX;
  }, []);

  const handleScroll = React.useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      return;
    }
    const nearBottom = checkNearBottom(el);
    autoScrollEnabledRef.current = nearBottom;
    setShowScrollBottom(!nearBottom);
  }, [checkNearBottom]);

  const scrollToBottom = React.useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) {
      return;
    }
    autoScrollEnabledRef.current = true;
    setShowScrollBottom(false);
    el.scrollTo({
      top: el.scrollHeight,
      behavior,
    });
  }, []);

  const lastMessage = messages[messages.length - 1];
  const scrollDependency = `${messages.length}:${lastMessage?.content.length ?? 0}:${isStreaming ? 1 : 0}:${showFeatureSkeleton ? 1 : 0}:${showFeatureFinalSkeleton ? 1 : 0}:${showStackSkeleton ? 1 : 0}:${showStackConfirmSkeleton ? 1 : 0}`;

  React.useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !autoScrollEnabledRef.current) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [scrollDependency]);

  React.useEffect(() => {
    if (!scrollRequest) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    const target = container.querySelector<HTMLElement>(
      `[data-stage-anchor="${scrollRequest.stage}"]`
    );
    if (!target) {
      return;
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    autoScrollEnabledRef.current = false;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
  }, [scrollRequest]);

  let lastAssistantIndex = -1;
  let lastAssistantTextIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (!candidate || candidate.role !== "assistant") {
      continue;
    }
    if (lastAssistantIndex === -1) {
      lastAssistantIndex = i;
    }
    const isTextMessage = candidate.kind !== "card" && !candidate.error;
    if (lastAssistantTextIndex === -1 && isTextMessage) {
      lastAssistantTextIndex = i;
    }
    if (lastAssistantIndex !== -1 && lastAssistantTextIndex !== -1) {
      break;
    }
  }

  return (
    <div className={cn("relative flex min-h-0 flex-1 flex-col", className)}>
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        role="region"
        aria-label={STRINGS.chat.threadLabel}
        className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
      >
        <div className="mx-auto flex w-full max-w-chat flex-col gap-6 pb-4">
          {messages.length === 0 &&
          !showFeatureSkeleton &&
          !showFeatureFinalSkeleton &&
          !showStackSkeleton &&
          !showStackConfirmSkeleton ? (
            <EmptyState
              className="py-12"
              icon={<MessageSquare className="size-8" strokeWidth={1.5} />}
              title={STRINGS.chat.emptyTitle}
              description={STRINGS.chat.emptyDescription}
            />
          ) : (
            <>
              {messages.map((item, index) => {
                const isLastAssistant = index === lastAssistantIndex;
                const isLastAssistantText = index === lastAssistantTextIndex;
                const featurePayload =
                  item.kind === "card" && item.cardType === "fitur" && projectId
                    ? parseFeatureCardPayload(item.payloadJson)
                    : null;
                const featureFinalPayload =
                  item.kind === "card" &&
                  item.cardType === "fitur_final" &&
                  projectId
                    ? parseFeatureFinalPayload(item.payloadJson)
                    : null;
                const stackWizardPayload =
                  item.kind === "card" &&
                  item.cardType === "stack_wizard" &&
                  projectId
                    ? parseStackWizardPayload(item.payloadJson)
                    : null;
                const stackConfirmPayload =
                  item.kind === "card" &&
                  item.cardType === "stack_confirm" &&
                  projectId
                    ? parseStackConfirmPayload(item.payloadJson)
                    : null;
                const cardNode =
                  featurePayload && projectId ? (
                    <FeatureChecklistCard
                      projectId={projectId}
                      messageId={item.id}
                      payload={featurePayload}
                      initialState={parseFeatureCardState(
                        item.stateJson,
                        featurePayload
                      )}
                      superseded={item.superseded === true}
                      disabled={isStreaming || proceedLoading}
                      onSubmitted={onFeatureSubmitted}
                      onUnauthorized={onUnauthorized}
                    />
                  ) : featureFinalPayload && projectId ? (
                    <FeatureFinalCard
                      projectId={projectId}
                      messageId={item.id}
                      payload={featureFinalPayload}
                      initialState={parseFeatureFinalState(item.stateJson)}
                      superseded={item.superseded === true}
                      disabled={isStreaming || proceedLoading}
                      onConfirmed={onFeaturesConfirmed}
                      onEditAgain={onRequestFeatureEdit}
                      onUnauthorized={onUnauthorized}
                    />
                  ) : stackWizardPayload && projectId ? (
                    <StackWizardCard
                      projectId={projectId}
                      messageId={item.id}
                      payload={stackWizardPayload}
                      initialState={parseStackWizardState(
                        item.stateJson,
                        stackWizardPayload
                      )}
                      superseded={item.superseded === true}
                      disabled={isStreaming || proceedLoading}
                      onSubmitted={onStackSubmitted}
                      onUnauthorized={onUnauthorized}
                    />
                  ) : stackConfirmPayload && projectId ? (
                    <StackConfirmCard
                      projectId={projectId}
                      messageId={item.id}
                      payload={stackConfirmPayload}
                      initialState={parseStackConfirmState(item.stateJson)}
                      superseded={item.superseded === true}
                      disabled={isStreaming || proceedLoading}
                      onApproved={onStackApproved}
                      onRetryVerification={onRetryStackVerification}
                      onContinuedUnverified={onContinuedUnverifiedStack}
                      onUnauthorized={onUnauthorized}
                    />
                  ) : null;

                return (
                  <MessageView
                    key={item.id}
                    role={item.role}
                    content={item.content}
                    isStreaming={item.isStreaming}
                    interrupted={item.interrupted}
                    isLastAssistant={isLastAssistant && !isStreaming}
                    canRetry={!isStreaming}
                    stageAnchor={item.stageAnchor}
                    showProceedButton={
                      showProceedButton && isLastAssistantText && !isStreaming
                    }
                    proceedLoading={proceedLoading}
                    onProceedToFeatures={onProceedToFeatures}
                    error={item.error}
                    cardNode={cardNode}
                    attachments={item.attachments}
                    onRetry={onRetry}
                  />
                );
              })}
              {showFeatureSkeleton ? (
                <FeatureChecklistSkeleton progressLabel={progressLabel} />
              ) : showFeatureFinalSkeleton ? (
                <FeatureFinalSkeleton progressLabel={progressLabel} />
              ) : showStackSkeleton ? (
                <StackWizardSkeleton progressLabel={progressLabel} />
              ) : showStackConfirmSkeleton ? (
                <StackConfirmSkeleton progressLabel={progressLabel} />
              ) : null}
            </>
          )}
        </div>
      </div>

      {showScrollBottom ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => scrollToBottom("smooth")}
            className="pointer-events-auto rounded-full"
          >
            <ArrowDown
              className="size-4 shrink-0"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{STRINGS.chat.scrollToBottom}</span>
          </Button>
        </div>
      ) : null}

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>
    </div>
  );
}
