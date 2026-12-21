import { NextResponse } from "next/server";
import { isHttpsRequest } from "@/server/auth/http";
import {
  getAuthState,
  getSessionFromRequest,
  isSessionValid,
  SESSION_REFRESH_INTERVAL_MS,
} from "@/server/auth/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const authState = getAuthState();
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const session = await getSessionFromRequest(request, responseHeaders, {
    secure: isHttpsRequest(request),
  });

  const authenticated = isSessionValid(session, authState);
  if (authenticated) {
    const nowMs = Date.now();
    if (
      typeof session.lastSeen !== "number" ||
      nowMs - session.lastSeen >= SESSION_REFRESH_INTERVAL_MS
    ) {
      session.lastSeen = nowMs;
      await session.save();
    }
  }

  return NextResponse.json(
    {
      authenticated,
      configured: authState.configured,
    },
    { status: 200, headers: responseHeaders }
  );
}
