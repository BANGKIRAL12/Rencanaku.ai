import { NextResponse } from "next/server";
import { verifyOrigin } from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: false,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  authResult.session.destroy();
  return new NextResponse(null, { status: 204, headers: responseHeaders });
}
