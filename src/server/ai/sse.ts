import type { ApiErrorCode } from "@/server/auth/http";

export interface SseEventMap {
  meta: { runId: string };
  delta: { text: string };
  card: { messageId: string; cardType: string; payload: unknown };
  progress: { step: number; total: number; label: string };
  doc: { type: string; section: string; status: string };
  usage: { in: number; out: number; estimated: boolean };
  done: { messageId?: string };
  error: { code: ApiErrorCode; message: string };
}

export type SseEventName = keyof SseEventMap;

export const SSE_RESPONSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

export function formatSseEvent<E extends SseEventName>(
  event: E,
  data: SseEventMap[E]
): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface SseWriter {
  send<E extends SseEventName>(event: E, data: SseEventMap[E]): boolean;
  readonly closed: boolean;
  readonly signal: AbortSignal;
}

export interface SseErrorDescriptor {
  code: ApiErrorCode;
  message: string;
}

export type SseStreamHandler = (writer: SseWriter) => Promise<void>;

export interface CreateSseResponseOptions {
  signal?: AbortSignal;
  onCancel?: () => void;
  mapError?: (error: unknown) => SseErrorDescriptor;
}

function defaultMapError(error: unknown): SseErrorDescriptor {
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown };
    if (
      typeof record.code === "string" &&
      typeof record.message === "string" &&
      record.message.trim().length > 0
    ) {
      return {
        code: record.code as ApiErrorCode,
        message: record.message,
      };
    }
  }
  return {
    code: "INTERNAL",
    message: "Terjadi kesalahan saat memproses aliran AI.",
  };
}

/**
 * Membentuk respons `text/event-stream` yang selalu diakhiri `done` atau `error`,
 * dan otomatis memicu `AbortSignal` ketika klien menutup koneksi.
 */
export function createSseResponse(
  handler: SseStreamHandler,
  options: CreateSseResponseOptions = {}
): Response {
  const encoder = new TextEncoder();
  const controller = new AbortController();

  const onExternalAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(options.signal?.reason);
    }
    options.onCancel?.();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      onExternalAbort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let closed = false;
  let terminalSent = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      const cleanup = (): void => {
        if (options.signal) {
          options.signal.removeEventListener("abort", onExternalAbort);
        }
      };

      const safeClose = (): void => {
        if (closed) {
          return;
        }
        closed = true;
        try {
          streamController.close();
        } catch {
          // Koneksi mungkin sudah ditutup klien.
        }
      };

      const writer: SseWriter = {
        get closed() {
          return closed;
        },
        get signal() {
          return controller.signal;
        },
        send(event, data) {
          if (closed || terminalSent) {
            return false;
          }
          if (event === "done" || event === "error") {
            terminalSent = true;
          }
          try {
            streamController.enqueue(encoder.encode(formatSseEvent(event, data)));
            return true;
          } catch {
            closed = true;
            return false;
          }
        },
      };

      try {
        await handler(writer);
        if (!terminalSent && !closed) {
          writer.send("done", {});
        }
      } catch (error) {
        if (!terminalSent && !closed) {
          const mapError = options.mapError ?? defaultMapError;
          const mapped = mapError(error);
          writer.send("error", mapped);
        }
      } finally {
        cleanup();
        safeClose();
      }
    },
    cancel() {
      closed = true;
      if (!controller.signal.aborted) {
        controller.abort();
      }
      if (options.signal) {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
      options.onCancel?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: SSE_RESPONSE_HEADERS,
  });
}
