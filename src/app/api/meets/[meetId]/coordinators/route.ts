import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { getAuthorizationErrorCode, requireMeetParticipant } from "@/lib/rbac";
import { getUserFullName } from "@/lib/userName";

const Body = z.object({ userId: z.string().min(1), granted: z.boolean() }).strict();

export async function PATCH(req: Request, { params }: { params: Promise<{ meetId: string }> }) {
  const { meetId } = await params;
  let access: Awaited<ReturnType<typeof requireMeetParticipant>>;
  try { access = await requireMeetParticipant(meetId); }
  catch (error) {
    const code = getAuthorizationErrorCode(error);
    if (!code) throw error;
    return NextResponse.json({ error: code }, { status: code === "UNAUTHORIZED" ? 401 : code === "NOT_FOUND" ? 404 : 403 });
  }
  // requireMeetParticipant identifies the home team's head coach here, not a deputy.
  if (access.user.role !== "ADMIN" && !access.isCoordinator) {
    return NextResponse.json({ error: "Only the head coordinator or an admin can manage deputy coordinators." }, { status: 403 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a coach and whether to grant access." }, { status: 400 });
  const { userId, granted } = parsed.data;
  const coach = await db.user.findUnique({ where: { id: userId } });
  if (coach?.role !== "COACH" || !access.meet.homeTeamId || coach.teamId !== access.meet.homeTeamId ||
    userId === access.user.id || userId === access.meet.homeTeam?.headCoachId) {
    return NextResponse.json({ error: "Choose another coach on the home team. The head coach always keeps access." }, { status: 400 });
  }
  const name = getUserFullName(coach) ?? coach.username;
  const now = new Date();
  await db.$transaction(async tx => {
    const previous = await tx.meetCoordinatorAccess.findUnique({ where: { meetId_userId: { meetId, userId } } });
    if (granted === Boolean(previous && !previous.revokedAt)) return;
    if (granted) {
      await tx.meetCoordinatorAccess.upsert({
        where: { meetId_userId: { meetId, userId } },
        create: { meetId, userId, grantedById: access.user.id },
        update: { grantedById: access.user.id, grantedAt: now, revokedAt: null },
      });
    } else {
      await tx.meetCoordinatorAccess.update({ where: { meetId_userId: { meetId, userId } }, data: { revokedAt: now } });
      await tx.meet.updateMany({ where: { id: meetId, lockedById: userId }, data: { lockedById: null, lockedAt: null, lockExpiresAt: null } });
    }
    await tx.meetChange.create({ data: { meetId, actorId: access.user.id, message: (granted ? "Granted" : "Revoked") + " coordinator access for " + name + "." } });
    await tx.meet.update({ where: { id: meetId }, data: { updatedById: access.user.id } });
  });
  return NextResponse.json({ ok: true });
}
