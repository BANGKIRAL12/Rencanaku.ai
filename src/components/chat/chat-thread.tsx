"use client";

import * as React from "react";
import { ArrowDown, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { ChatMessageAttachment } from "@/types/project";
import { MessageView } from "./message-view";

export interface ThreadMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  interrupted?: boolean;
  error?: { code: string; message: string } | null;
  attachments?: ChatMessageAttachment[];
}

export interface ChatThreadProps {
  messages: ThreadMessageItem[];
  isStreaming: boolean;
  liveAnnouncement: string;
  onRetry?: () => void;
  className?: string;
}

const NEAR_BOTTOM_THRESHOLD_PX = 120;

export function ChatThread({
  messages,
  isStreaming,
  liveAnnouncement,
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
  const scrollDependency = `${messages.length}:${lastMessage?.content.length ?? 0}:${isStreaming ? 1 : 0}`;

  React.useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !autoScrollEnabledRef.current) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [scrollDependency]);

  let lastAssistantIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "assistant") {
      lastAssistantIndex = i;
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
          {messages.length === 0 ? (
            <EmptyState
              className="py-12"
              icon={<MessageSquare className="size-8" strokeWidth={1.5} />}
              title={STRINGS.chat.emptyTitle}
              description={STRINGS.chat.emptyDescription}
            />
          ) : (
            messages.map((item, index) => {
              const isLastAssistant = index === lastAssistantIndex;
              return (
                <MessageView
                  key={item.id}
                  role={item.role}
                  content={item.content}
                  isStreaming={item.isStreaming}
                  interrupted={item.interrupted}
                  isLastAssistant={isLastAssistant && !isStreaming}
                  canRetry={!isStreaming}
                  error={item.error}
                  attachments={item.attachments}
                  onRetry={onRetry}
                />
              );
            })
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
