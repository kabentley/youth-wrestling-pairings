import { createHash } from "node:crypto";

import { NextResponse } from "next/server";

import { db } from "@/lib/db";

export async function GET(req: Request) {
  const league = await db.league.findFirst({
    select: { logoData: true, logoType: true },
  });
  if (!league?.logoData || !league.logoType) {
    return new NextResponse(null, { status: 404 });
  }

  const etag = `"${createHash("sha256").update(league.logoData).digest("base64url")}"`;
  const headers = {
    "Content-Type": league.logoType,
    "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
    ETag: etag,
  };
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers });
  }

  return new NextResponse(league.logoData, { headers });
}
