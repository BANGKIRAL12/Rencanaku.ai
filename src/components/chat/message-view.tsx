"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowRight,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Square,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { ChatMessageAttachment, ProjectStage } from "@/types/project";

export interface MessageViewProps {
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  interrupted?: boolean;
  isLastAssistant?: boolean;
  canRetry?: boolean;
  stageAnchor?: ProjectStage | null;
  showProceedButton?: boolean;
  proceedLoading?: boolean;
  onProceedToFeatures?: () => void;
  error?: { code: string; message: string } | null;
  cardNode?: React.ReactNode;
  attachments?: ChatMessageAttachment[];
  onRetry?: () => void;
  className?: string;
}

function sanitizeHref(href: string | undefined): string | undefined {
  if (!href) {
    return undefined;
  }
  const trimmed = href.trim();
  if (trimmed.startsWith("#")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, "https://example.invalid");
    if (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
    ) {
      return trimmed;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function MarkdownCodeBlock({ codeText }: { codeText: string }) {
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="relative my-3 rounded-md border border-border bg-secondary">
      <button
        type="button"
        onClick={() => {
          void handleCopy();
        }}
        aria-label={copied ? STRINGS.chat.copiedCode : STRINGS.chat.copyCode}
        className={cn(
          "absolute top-2 right-2 inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-text",
          "transition-colors duration-150 ease-out hover:bg-border",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        )}
      >
        {copied ? (
          <>
            <Check className="size-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
            <span>{STRINGS.chat.copiedCode}</span>
          </>
        ) : (
          <>
            <Copy className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden sm:inline">{STRINGS.actions.copy}</span>
          </>
        )}
      </button>
      <div className="overflow-x-auto p-4 pr-16">
        <code className="font-mono text-code text-text whitespace-pre">
          {codeText}
        </code>
      </div>
    </div>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-6 mb-3 text-2xl font-semibold tracking-tight text-text first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-8 mb-3 text-xl font-semibold tracking-tight text-text first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-6 mb-3 text-base font-semibold text-text first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-4 mb-2 text-sm font-semibold text-text first:mt-0">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="mb-3 max-w-prose text-base text-text last:mb-0">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="mb-3 list-disc space-y-1 pl-6 text-base text-text last:mb-0">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-3 list-decimal space-y-1 pl-6 text-base text-text last:mb-0">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="text-base text-text">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-border-strong pl-4 text-text-muted">
      {children}
    </blockquote>
  ),
  a: ({ href, children }) => {
    const safeHref = sanitizeHref(href);
    if (!safeHref) {
      return <span className="text-text">{children}</span>;
    }
    const isExternal = safeHref.startsWith("http://") || safeHref.startsWith("https://");
    return (
      <a
        href={safeHref}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer nofollow" : undefined}
        className="text-text underline underline-offset-2 hover:decoration-2"
      >
        {children}
      </a>
    );
  },
  hr: () => <hr className="my-6 border-border" />,
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-left text-sm text-text">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-secondary">{children}</thead>,
  th: ({ children }) => (
    <th className="border-b border-border px-3 py-2 font-semibold text-text">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-border px-3 py-2 text-text last:border-b-0">
      {children}
    </td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children).replace(/\n$/, "");
    const isBlock = Boolean(className?.includes("language-")) || text.includes("\n");
    if (isBlock) {
      return <MarkdownCodeBlock codeText={text} />;
    }
    return (
      <code className="rounded-sm bg-secondary px-1 py-0.5 font-mono text-code text-text">
        {children}
      </code>
    );
  },
};

function MessageAttachments({
  attachments,
}: {
  attachments: ChatMessageAttachment[];
}) {
  if (attachments.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap justify-end gap-2">
      {attachments.map((att) => {
        const isImg = att.kind === "image" || att.kind === "frame";
        return (
          <div
            key={att.id}
            className="flex items-center gap-2 rounded-md border border-border bg-surface px-2 py-1 text-xs text-text"
          >
            {isImg && att.thumb_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={att.thumb_url}
                alt={att.frame_label ?? att.filename}
                className="h-8 w-8 rounded-sm object-cover"
              />
            ) : isImg ? (
              <ImageIcon className="size-4 shrink-0 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <FileText className="size-4 shrink-0 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="max-w-40 truncate font-medium">
              {att.frame_label ?? att.filename}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function MessageView({
  role,
  content,
  isStreaming = false,
  interrupted = false,
  isLastAssistant = false,
  canRetry = false,
  stageAnchor = null,
  showProceedButton = false,
  proceedLoading = false,
  onProceedToFeatures,
  error = null,
  cardNode = null,
  attachments,
  onRetry,
  className,
}: MessageViewProps) {
  if (role === "user") {
    return (
      <article
        aria-label={STRINGS.chat.userLabel}
        className={cn("flex w-full flex-col items-end gap-2", className)}
      >
        {attachments && attachments.length > 0 ? (
          <MessageAttachments attachments={attachments} />
        ) : null}
        {content.trim().length > 0 ? (
          <div className="max-w-[85%] rounded-lg bg-secondary px-4 py-3 text-base text-text break-words whitespace-pre-wrap">
            {content}
          </div>
        ) : null}
      </article>
    );
  }

  if (error) {
    return (
      <article
        aria-label={STRINGS.chat.errorTitle}
        className={cn("flex w-full flex-col gap-3", className)}
      >
        {content.trim().length > 0 ? (
          <div className="w-full text-base text-text break-words">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={MARKDOWN_COMPONENTS}
            >
              {content}
            </ReactMarkdown>
          </div>
        ) : null}
        <Banner
          variant="danger"
          action={
            onRetry ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={onRetry}
                disabled={!canRetry}
                aria-label={STRINGS.chat.retryAria}
              >
                <RotateCcw
                  className="size-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{STRINGS.actions.retry}</span>
              </Button>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-text">
                {STRINGS.chat.errorTitle}
              </span>
              <code className="rounded-sm border border-danger bg-surface px-1 py-0.5 font-mono text-xs text-text">
                {error.code}
              </code>
            </div>
            <p className="text-sm text-text break-words">{error.message}</p>
          </div>
        </Banner>
      </article>
    );
  }

  return (
    <article
      aria-label={STRINGS.chat.assistantLabel}
      data-stage-anchor={stageAnchor ?? undefined}
      className={cn("flex w-full flex-col gap-2 scroll-mt-4", className)}
    >
      {cardNode ? (
        <div className="w-full">{cardNode}</div>
      ) : content.length > 0 ? (
        <div className="w-full text-base text-text break-words">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={MARKDOWN_COMPONENTS}
          >
            {content}
          </ReactMarkdown>
        </div>
      ) : null}

      {cardNode ? null : isStreaming ? (
        <p className="text-xs font-medium text-text-muted">
          {STRINGS.chat.writing}
        </p>
      ) : interrupted ||
        (isLastAssistant && onRetry) ||
        (showProceedButton && onProceedToFeatures) ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {showProceedButton && onProceedToFeatures ? (
            <Button
              variant="secondary"
              size="sm"
              loading={proceedLoading}
              disabled={proceedLoading}
              onClick={onProceedToFeatures}
            >
              <span>{STRINGS.actions.proceedToFeatures}</span>
              <ArrowRight
                className="size-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </Button>
          ) : null}
          {interrupted ? (
            <Badge
              variant="warning"
              icon={<Square className="size-3 fill-current" strokeWidth={1.5} />}
            >
              {STRINGS.chat.stoppedLabel}
            </Badge>
          ) : null}
          {isLastAssistant && onRetry ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRetry}
              disabled={!canRetry || proceedLoading}
              aria-label={STRINGS.chat.retryAria}
            >
              <RotateCcw
                className="size-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{STRINGS.actions.retry}</span>
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
