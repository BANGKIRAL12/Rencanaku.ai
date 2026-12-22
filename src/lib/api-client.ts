import type { ProjectActionPayload } from "@/types/actions";
import type { AttachmentResponse } from "@/types/attachments";
import type {
  ProjectDetailResponse,
  ProjectRecord,
  ProjectSummary,
} from "@/types/project";
import { parseSseBuffer } from "./chat-transport";
import type {
  ModelsListResponse,
  UpdateModelInput,
  UpdateModelResponse,
} from "@/types/models";
import type {
  SettingsResponse,
  TestConnectionInput,
  TestConnectionResponse,
  TestModelInput,
  TestModelResponse,
  UpdateSettingsInput,
} from "@/types/settings";
import type { TranscribeResponse } from "@/types/voice";

export interface ApiErrorPayload {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  retryAfterSeconds?: number;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string[]>;
  readonly retryAfterSeconds?: number;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = payload.code;
    this.fieldErrors = payload.fieldErrors;
    this.retryAfterSeconds = payload.retryAfterSeconds;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiErrorPayload> {
  try {
    const data = (await response.json()) as { error?: ApiErrorPayload };
    if (data?.error && typeof data.error.message === "string") {
      return data.error;
    }
  } catch {
    // Abaikan kegagalan parsing JSON error.
  }
  return {
    code: "INTERNAL",
    message: "Terjadi kesalahan pada server.",
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorPayload = await parseErrorResponse(response);
    throw new ApiClientError(response.status, errorPayload);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function getAuthSession(): Promise<{
  authenticated: boolean;
  configured: boolean;
}> {
  const response = await fetch("/api/auth/session", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseErrorResponse(response));
  }
  return (await response.json()) as {
    authenticated: boolean;
    configured: boolean;
  };
}

export async function setupPassword(input: {
  password: string;
  confirm: string;
}): Promise<{ ok: true }> {
  return postJson<{ ok: true }>("/api/auth/setup", input);
}

export async function loginWithPassword(input: {
  password: string;
  next?: string;
}): Promise<{ ok: true; next: string }> {
  return postJson<{ ok: true; next: string }>("/api/auth/login", input);
}

export async function logoutSession(): Promise<void> {
  await postJson<void>("/api/auth/logout", {});
}

export async function changePassword(input: {
  current: string;
  next: string;
  confirm: string;
}): Promise<void> {
  await postJson<void>("/api/auth/change-password", input);
}

async function requestJson<T>(
  url: string,
  init: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: {
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errorPayload = await parseErrorResponse(response);
    throw new ApiClientError(response.status, errorPayload);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function listProjects(): Promise<{ projects: ProjectSummary[] }> {
  return requestJson<{ projects: ProjectSummary[] }>("/api/projects", {
    method: "GET",
  });
}

export async function createProject(input: {
  title: string;
}): Promise<{ projectId: string; project: ProjectRecord }> {
  return requestJson<{ projectId: string; project: ProjectRecord }>(
    "/api/projects",
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function createProjectFromPrompt(input: {
  text: string;
  attachmentIds: string[];
  modelId: string | null;
}): Promise<{ projectId: string; project: ProjectRecord }> {
  return requestJson<{ projectId: string; project: ProjectRecord }>(
    "/api/projects",
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function getProject(id: string): Promise<ProjectDetailResponse> {
  return requestJson<ProjectDetailResponse>(
    `/api/projects/${encodeURIComponent(id)}`,
    {
      method: "GET",
    }
  );
}

export async function updateProject(
  id: string,
  input: { title: string }
): Promise<{ project: ProjectRecord }> {
  return requestJson<{ project: ProjectRecord }>(
    `/api/projects/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
}

export async function deleteProject(id: string): Promise<void> {
  await requestJson<void>(`/api/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function cancelProjectRun(id: string): Promise<void> {
  await requestJson<void>(
    `/api/projects/${encodeURIComponent(id)}/runs/cancel`,
    {
      method: "POST",
    }
  );
}

export async function updateCardState(
  projectId: string,
  messageId: string,
  state: unknown,
  options?: { signal?: AbortSignal }
): Promise<void> {
  await requestJson<void>(
    `/api/projects/${encodeURIComponent(projectId)}/cards/${encodeURIComponent(messageId)}/state`,
    {
      method: "PATCH",
      body: JSON.stringify({ state }),
      signal: options?.signal,
    }
  );
}

export interface RunProjectActionResult {
  messageId?: string;
}

export async function runProjectAction(
  projectId: string,
  payload: ProjectActionPayload,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: { step: number; total: number; label: string }) => void;
    onCard?: (card: { messageId: string; cardType: string; payload: unknown }) => void;
  }
): Promise<RunProjectActionResult> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/actions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(payload),
      signal: options?.signal,
    }
  );

  if (!response.ok) {
    const errorPayload = await parseErrorResponse(response);
    throw new ApiClientError(response.status, errorPayload);
  }

  if (!response.body) {
    return {};
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let messageId: string | undefined;

  const processEvents = (events: Array<{ event: string; data: string }>) => {
    for (const ev of events) {
      let parsed: Record<string, unknown> = {};
      try {
        const raw: unknown = JSON.parse(ev.data);
        if (raw && typeof raw === "object") {
          parsed = raw as Record<string, unknown>;
        }
      } catch {
        // Abaikan payload non-JSON.
      }

      if (ev.event === "error") {
        const code =
          typeof parsed.code === "string" ? parsed.code : "INTERNAL";
        const message =
          typeof parsed.message === "string"
            ? parsed.message
            : "Gagal memproses aksi proyek.";
        throw new ApiClientError(code === "CONFLICT" ? 409 : 500, {
          code,
          message,
        });
      }

      if (ev.event === "progress") {
        const step = typeof parsed.step === "number" ? parsed.step : 0;
        const total = typeof parsed.total === "number" ? parsed.total : 1;
        const label = typeof parsed.label === "string" ? parsed.label : "";
        options?.onProgress?.({ step, total, label });
      }

      if (
        ev.event === "card" &&
        typeof parsed.messageId === "string" &&
        typeof parsed.cardType === "string"
      ) {
        options?.onCard?.({
          messageId: parsed.messageId,
          cardType: parsed.cardType,
          payload: parsed.payload,
        });
      }

      if (ev.event === "done" && typeof parsed.messageId === "string") {
        messageId = parsed.messageId;
      }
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
      processEvents(events);
    }

    if (buffer.trim()) {
      const { events } = parseSseBuffer(`${buffer}\n\n`);
      processEvents(events);
    }
  } finally {
    reader.releaseLock();
  }

  return { messageId };
}

export async function getSettings(): Promise<SettingsResponse> {
  return requestJson<SettingsResponse>("/api/settings", {
    method: "GET",
  });
}

export async function updateSettings(
  input: UpdateSettingsInput
): Promise<SettingsResponse> {
  return requestJson<SettingsResponse>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function testGatewayConnection(
  input?: TestConnectionInput
): Promise<TestConnectionResponse> {
  return requestJson<TestConnectionResponse>("/api/settings/test-connection", {
    method: "POST",
    body: input ? JSON.stringify(input) : undefined,
  });
}

export async function testGatewayModel(
  input: TestModelInput
): Promise<TestModelResponse> {
  return requestJson<TestModelResponse>("/api/settings/test-model", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listModels(): Promise<ModelsListResponse> {
  return requestJson<ModelsListResponse>("/api/models", {
    method: "GET",
  });
}

export async function refreshModels(): Promise<ModelsListResponse> {
  return requestJson<ModelsListResponse>("/api/models/refresh", {
    method: "POST",
  });
}

export async function updateModel(
  id: string,
  input: UpdateModelInput
): Promise<UpdateModelResponse> {
  return requestJson<UpdateModelResponse>(
    `/api/models/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    }
  );
}

export async function uploadAttachment(input: {
  file: File;
  modelId: string | null;
  frameGroup?: string;
  frameLabel?: string;
  signal?: AbortSignal;
}): Promise<AttachmentResponse> {
  const formData = new FormData();
  formData.append("file", input.file);
  if (input.modelId) {
    formData.append("modelId", input.modelId);
  }
  if (input.frameGroup) {
    formData.append("frameGroup", input.frameGroup);
  }
  if (input.frameLabel) {
    formData.append("frameLabel", input.frameLabel);
  }

  const response = await fetch("/api/attachments", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    body: formData,
    signal: input.signal,
  });

  if (!response.ok) {
    const errorPayload = await parseErrorResponse(response);
    throw new ApiClientError(response.status, errorPayload);
  }

  return (await response.json()) as AttachmentResponse;
}

export async function deleteAttachment(id: string): Promise<void> {
  await requestJson<void>(`/api/attachments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function transcribeAudio(input: {
  audio: Blob;
  filename: string;
  signal?: AbortSignal;
}): Promise<TranscribeResponse> {
  const formData = new FormData();
  formData.append("audio", input.audio, input.filename);

  const response = await fetch("/api/transcribe", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    body: formData,
    signal: input.signal,
  });

  if (!response.ok) {
    const errorPayload = await parseErrorResponse(response);
    throw new ApiClientError(response.status, errorPayload);
  }

  return (await response.json()) as TranscribeResponse;
}
