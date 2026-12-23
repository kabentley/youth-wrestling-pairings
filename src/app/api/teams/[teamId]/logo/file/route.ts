import { createHash } from "node:crypto";

import { NextResponse } from "next/server";

import { db } from "@/lib/db";

export async function GET(req: Request, { params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { logoData: true, logoType: true },
  });
  if (!team?.logoData || !team.logoType) {
    return new NextResponse(null, { status: 404 });
  }

  const etag = `"${createHash("sha256").update(team.logoData).digest("base64url")}"`;
  const headers = {
    "Content-Type": team.logoType,
    "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
    ETag: etag,
  };
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers });
  }

  return new NextResponse(team.logoData, { headers });
}
