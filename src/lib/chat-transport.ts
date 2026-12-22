import type { ChatRequestOptions, ChatTransport, UIMessage, UIMessageChunk } from "ai";
import type { ChatMessageAttachment } from "@/types/project";

export interface WorkspaceMessageMetadata {
  dbId?: string;
  seq?: number;
  kind?: "text" | "card";
  cardType?: string | null;
  payloadJson?: string | null;
  stateJson?: string | null;
  interrupted?: boolean;
  superseded?: boolean;
  errorCode?: string;
  errorMessage?: string;
  attachments?: ChatMessageAttachment[];
  createdAt?: string;
}

export interface WorkspaceUIDataTypes {
  [key: string]: unknown;
  meta: { runId: string };
  usage: { in: number; out: number; estimated: boolean };
  progress: { step: number; total: number; label: string };
  doc: { type: string; section: string; status: string };
  card: { messageId: string; cardType: string; payload: unknown };
}

export type WorkspaceUIMessage = UIMessage<
  WorkspaceMessageMetadata,
  WorkspaceUIDataTypes
>;

export interface ParsedSseEvent {
  event: string;
  data: string;
}

/**
 * Parser SSE inkremental untuk protokol PRD 9.4 (`event: ...\ndata: ...\n\n`).
 */
export function parseSseBuffer(
  buffer: string
): { events: ParsedSseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) {
      continue;
    }
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) {
        continue;
      }
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join("\n") });
    }
  }

  return { events, rest };
}

export interface ChatTransportErrorPayload {
  code: string;
  message: string;
  status?: number;
}

export class ChatStreamError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(payload: ChatTransportErrorPayload) {
    super(payload.message);
    this.name = "ChatStreamError";
    this.code = payload.code;
    this.status = payload.status;
  }
}

export interface RencanakuChatTransportOptions {
  projectId: string;
  onUnauthorized?: () => void;
  onUsage?: (usage: { in: number; out: number; estimated: boolean }) => void;
  onProgress?: (progress: { step: number; total: number; label: string }) => void;
  onCard?: (card: { messageId: string; cardType: string; payload: unknown }) => void;
  onMeta?: (meta: { runId: string }) => void;
  onDone?: (payload: { messageId?: string }) => void;
  onErrorEvent?: (error: ChatTransportErrorPayload) => void;
}

export interface ChatTransportRequestBody {
  text?: string;
  attachmentIds?: string[];
  modelId?: string;
  context?: { promptBlockId?: string; sectionRef?: string };
  resume?: boolean;
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Abaikan payload JSON rusak.
  }
  return {};
}

function extractUserText(message: WorkspaceUIMessage | undefined): string {
  if (!message) {
    return "";
  }
  return message.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("");
}

/**
 * Adaptor `ChatTransport` untuk `@ai-sdk/react` (`useChat`) yang memetakan
 * aliran SSE protokol PRD bagian 9.4 menjadi `UIMessageChunk`.
 */
export function createRencanakuChatTransport(
  options: RencanakuChatTransportOptions
): ChatTransport<WorkspaceUIMessage> {
  const endpoint = `/api/projects/${encodeURIComponent(options.projectId)}/chat`;

  return {
    async sendMessages(params: {
      trigger: "submit-message" | "regenerate-message";
      chatId: string;
      messageId: string | undefined;
      messages: WorkspaceUIMessage[];
      abortSignal: AbortSignal | undefined;
    } & ChatRequestOptions): Promise<ReadableStream<UIMessageChunk>> {
      const requestBody = (params.body ?? {}) as ChatTransportRequestBody;
      const isResume =
        requestBody.resume === true || params.trigger === "regenerate-message";

      const lastUser = [...params.messages]
        .reverse()
        .find((msg) => msg.role === "user");

      const payload: ChatTransportRequestBody = isResume
        ? {
            resume: true,
            ...(requestBody.modelId ? { modelId: requestBody.modelId } : {}),
            ...(requestBody.context ? { context: requestBody.context } : {}),
          }
        : {
            text: requestBody.text ?? extractUserText(lastUser),
            attachmentIds: requestBody.attachmentIds ?? [],
            ...(requestBody.modelId ? { modelId: requestBody.modelId } : {}),
            ...(requestBody.context ? { context: requestBody.context } : {}),
          };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(params.headers instanceof Headers
            ? Object.fromEntries(params.headers.entries())
            : params.headers),
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify(payload),
        signal: params.abortSignal,
      });

      if (!response.ok) {
        let code = "INTERNAL";
        let message = "Terjadi kesalahan saat mengirim pesan.";
        try {
          const json = (await response.json()) as {
            error?: { code?: string; message?: string };
          };
          if (json?.error?.code) {
            code = json.error.code;
          }
          if (json?.error?.message) {
            message = json.error.message;
          }
        } catch {
          // Gunakan pesan bawaan.
        }
        if (response.status === 401) {
          options.onUnauthorized?.();
        }
        const errPayload = { code, message, status: response.status };
        options.onErrorEvent?.(errPayload);
        throw new ChatStreamError(errPayload);
      }

      if (!response.body) {
        const errPayload = {
          code: "INTERNAL",
          message: "Aliran respons dari server tidak tersedia.",
        };
        options.onErrorEvent?.(errPayload);
        throw new ChatStreamError(errPayload);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const textPartId = `text-${Date.now()}`;

      return new ReadableStream<UIMessageChunk>({
        async start(controller) {
          let buffer = "";
          let textStarted = false;
          let finished = false;

          const enqueueChunk = (chunk: UIMessageChunk) => {
            try {
              controller.enqueue(chunk);
            } catch {
              // Stream mungkin sudah ditutup.
            }
          };

          const handleEvent = (sseEvent: ParsedSseEvent) => {
            const parsed = safeJsonParse(sseEvent.data);
            switch (sseEvent.event) {
              case "meta": {
                const runId =
                  typeof parsed.runId === "string" ? parsed.runId : "";
                enqueueChunk({ type: "start" });
                if (runId) {
                  options.onMeta?.({ runId });
                }
                break;
              }
              case "delta": {
                const text = typeof parsed.text === "string" ? parsed.text : "";
                if (!textStarted) {
                  textStarted = true;
                  enqueueChunk({ type: "text-start", id: textPartId });
                }
                if (text.length > 0) {
                  enqueueChunk({
                    type: "text-delta",
                    id: textPartId,
                    delta: text,
                  });
                }
                break;
              }
              case "progress": {
                const step = typeof parsed.step === "number" ? parsed.step : 0;
                const total = typeof parsed.total === "number" ? parsed.total : 1;
                const label = typeof parsed.label === "string" ? parsed.label : "";
                options.onProgress?.({ step, total, label });
                break;
              }
              case "card": {
                const messageId =
                  typeof parsed.messageId === "string" ? parsed.messageId : "";
                const cardType =
                  typeof parsed.cardType === "string" ? parsed.cardType : "";
                if (messageId && cardType) {
                  options.onCard?.({
                    messageId,
                    cardType,
                    payload: parsed.payload,
                  });
                }
                break;
              }
              case "usage": {
                const tokensIn =
                  typeof parsed.in === "number" ? parsed.in : 0;
                const tokensOut =
                  typeof parsed.out === "number" ? parsed.out : 0;
                const estimated = parsed.estimated === true;
                options.onUsage?.({ in: tokensIn, out: tokensOut, estimated });
                break;
              }
              case "done": {
                if (textStarted) {
                  enqueueChunk({ type: "text-end", id: textPartId });
                  textStarted = false;
                }
                const messageId =
                  typeof parsed.messageId === "string"
                    ? parsed.messageId
                    : undefined;
                if (messageId) {
                  enqueueChunk({
                    type: "message-metadata",
                    messageMetadata: { dbId: messageId },
                  });
                }
                enqueueChunk({ type: "finish", finishReason: "stop" });
                finished = true;
                options.onDone?.({ messageId });
                break;
              }
              case "error": {
                if (textStarted) {
                  enqueueChunk({ type: "text-end", id: textPartId });
                  textStarted = false;
                }
                const code =
                  typeof parsed.code === "string" ? parsed.code : "INTERNAL";
                const message =
                  typeof parsed.message === "string"
                    ? parsed.message
                    : "Terjadi kesalahan saat memproses jawaban AI.";
                const errPayload = { code, message };
                options.onErrorEvent?.(errPayload);
                enqueueChunk({
                  type: "error",
                  errorText: JSON.stringify(errPayload),
                });
                finished = true;
                break;
              }
              default:
                break;
            }
          };

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) {
                break;
              }
              buffer += decoder.decode(value, { stream: true });
              const { events, rest } = parseSseBuffer(buffer);
              buffer = rest;
              for (const ev of events) {
                handleEvent(ev);
              }
            }

            if (buffer.trim()) {
              const { events } = parseSseBuffer(`${buffer}\n\n`);
              for (const ev of events) {
                handleEvent(ev);
              }
            }

            if (!finished) {
              if (textStarted) {
                enqueueChunk({ type: "text-end", id: textPartId });
              }
              enqueueChunk({ type: "finish", finishReason: "stop" });
              options.onDone?.({});
            }
          } catch (error) {
            if (params.abortSignal?.aborted) {
              if (textStarted) {
                enqueueChunk({ type: "text-end", id: textPartId });
              }
              enqueueChunk({ type: "abort", reason: "user_stop" });
            } else {
              const errPayload = {
                code: "INTERNAL",
                message:
                  error instanceof Error
                    ? error.message
                    : "Koneksi ke server terputus.",
              };
              options.onErrorEvent?.(errPayload);
              enqueueChunk({
                type: "error",
                errorText: JSON.stringify(errPayload),
              });
            }
          } finally {
            reader.releaseLock();
            try {
              controller.close();
            } catch {
              // Abaikan jika sudah tertutup.
            }
          }
        },
        cancel() {
          void reader.cancel().catch(() => {});
        },
      });
    },

    async reconnectToStream(): Promise<ReadableStream<UIMessageChunk> | null> {
      return null;
    },
  };
}
