import { NextRequest, NextResponse } from "next/server";

import { probeGoogleAvailability } from "@/lib/auth/googleAvailability";

export async function GET(request: NextRequest) {
  return NextResponse.json(await probeGoogleAvailability(request.nextUrl.origin), {
    headers: { "Cache-Control": "no-store" },
  });
}
