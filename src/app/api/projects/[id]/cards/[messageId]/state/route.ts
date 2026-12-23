import { z } from "zod";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { featureCardStateSchema } from "@/server/db/features";
import { getMessageById, updateMessageStateJson } from "@/server/db/messages";
import { getProjectById, isSafeProjectId } from "@/server/db/projects";
import { stackWizardStateSchema } from "@/server/db/stack";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; messageId: string }>;
}

const patchCardStateBodySchema = z.object({
  state: z.unknown(),
});

function appendSetCookies(from: Headers, target: Response): Response {
  const getSetCookie = (
    from as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const cookies =
    typeof getSetCookie === "function"
      ? getSetCookie.call(from)
      : (() => {
          const single = from.get("set-cookie");
          return single ? [single] : [];
        })();
  for (const cookie of cookies) {
    target.headers.append("set-cookie", cookie);
  }
  return target;
}

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<Response> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: true,
  });
  if (!authResult.ok) {
    return authResult.response;
  }

  const { id: projectId, messageId } = await context.params;
  if (!isSafeProjectId(projectId) || !messageId.trim() || messageId.length > 128) {
    return apiError("NOT_FOUND", "Kartu tidak ditemukan.", 404);
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const outerParsed = patchCardStateBodySchema.safeParse(bodyResult.data);
  if (!outerParsed.success || outerParsed.data.state === undefined) {
    return apiError("VALIDATION", "Data keadaan kartu tidak valid.", 422, {
      fieldErrors: { state: ["Kolom state wajib diisi."] },
    });
  }

  const db = getDb();
  const project = getProjectById(db, projectId);
  if (!project) {
    return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
  }

  const message = getMessageById(db, projectId, messageId);
  if (!message || message.kind !== "card") {
    return apiError("NOT_FOUND", "Kartu tidak ditemukan.", 404);
  }

  if (message.superseded === 1) {
    return apiError(
      "CONFLICT",
      "Kartu ini sudah digantikan dan bersifat hanya baca.",
      409
    );
  }

  if (message.card_type === "fitur") {
    if (message.state_json) {
      try {
        const existingState = JSON.parse(message.state_json) as Record<
          string,
          unknown
        >;
        if (existingState?.submitted === true) {
          return apiError(
            "CONFLICT",
            "Kartu fitur ini sudah dikirim dan bersifat hanya baca.",
            409
          );
        }
      } catch {
        // Abaikan state lama rusak agar bisa ditimpa dengan state baru yang valid.
      }
    }

    const validatedState = featureCardStateSchema.safeParse(
      outerParsed.data.state
    );
    if (!validatedState.success) {
      return apiError(
        "VALIDATION",
        "Keadaan kartu fitur tidak valid.",
        422,
        {
          fieldErrors: extractZodFieldErrors(validatedState.error.issues),
        }
      );
    }

    // Pastikan klien tidak menandai submitted=true lewat endpoint autosave.
    const sanitizedState = {
      selections: validatedState.data.selections,
      extras: validatedState.data.extras,
      note: validatedState.data.note,
      submitted: false,
    };

    const ok = updateMessageStateJson(
      db,
      projectId,
      messageId,
      JSON.stringify(sanitizedState)
    );
    if (!ok) {
      return apiError("NOT_FOUND", "Kartu tidak ditemukan.", 404);
    }

    return appendSetCookies(
      responseHeaders,
      new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
    );
  }

  if (message.card_type === "stack_wizard") {
    if (message.state_json) {
      try {
        const existingState = JSON.parse(message.state_json) as Record<
          string,
          unknown
        >;
        if (existingState?.submitted === true) {
          return apiError(
            "CONFLICT",
            "Kartu wizard stack ini sudah dikirim dan bersifat hanya baca.",
            409
          );
        }
      } catch {
        // Abaikan state lama rusak agar bisa ditimpa dengan state baru yang valid.
      }
    }

    const validatedState = stackWizardStateSchema.safeParse(
      outerParsed.data.state
    );
    if (!validatedState.success) {
      return apiError(
        "VALIDATION",
        "Keadaan kartu wizard stack tidak valid.",
        422,
        {
          fieldErrors: extractZodFieldErrors(validatedState.error.issues),
        }
      );
    }

    // Pastikan klien tidak menandai submitted=true lewat endpoint autosave.
    const sanitizedState = {
      currentIndex: validatedState.data.currentIndex,
      answers: validatedState.data.answers,
      submitted: false,
    };

    const ok = updateMessageStateJson(
      db,
      projectId,
      messageId,
      JSON.stringify(sanitizedState)
    );
    if (!ok) {
      return apiError("NOT_FOUND", "Kartu tidak ditemukan.", 404);
    }

    return appendSetCookies(
      responseHeaders,
      new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
    );
  }

  if (
    outerParsed.data.state === null ||
    typeof outerParsed.data.state !== "object"
  ) {
    return apiError("VALIDATION", "State kartu harus berupa objek JSON.", 422);
  }

  try {
    const serialized = JSON.stringify(outerParsed.data.state);
    const ok = updateMessageStateJson(db, projectId, messageId, serialized);
    if (!ok) {
      return apiError("NOT_FOUND", "Kartu tidak ditemukan.", 404);
    }
    return appendSetCookies(
      responseHeaders,
      new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
    );
  } catch (error) {
    logger.error("Gagal menyimpan keadaan kartu", { projectId, messageId, error });
    return apiError("INTERNAL", "Gagal menyimpan keadaan kartu.", 500);
  }
}
