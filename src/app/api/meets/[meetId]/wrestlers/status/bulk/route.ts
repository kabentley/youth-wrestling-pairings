import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { logMeetChange } from "@/lib/meetActivity";
import { getMeetCoordinatorAccess } from "@/lib/meetCoordinator";
import { getMeetLockError, requireMeetLock } from "@/lib/meetLock";
import { normalizeMeetPhase } from "@/lib/meetPhase";
import { buildMeetStatusAttribution } from "@/lib/meetStatusAttribution";
import { requireRole } from "@/lib/rbac";
import { deleteBoutsAndRenumber } from "@/lib/renumberBouts";

const BodySchema = z.object({
  action: z.enum(["CLEAR", "SET"]),
  status: z.enum(["COMING", "NOT_COMING", "LATE", "EARLY"]).nullable().optional(),
  teamId: z.string().nullable().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ meetId: string }> }) {
  const { meetId } = await params;
  const { user } = await requireRole("COACH");
  const meet = await db.meet.findUnique({
    where: { id: meetId },
    select: {
      deletedAt: true,
      status: true,
      homeTeam: { select: { headCoachId: true } },
      meetTeams: { select: { teamId: true } },
      lockAccesses: {
        where: { userId: user.id },
        select: { userId: true },
      },
    },
  });
  if (!meet || meet.deletedAt) {
    return NextResponse.json({ error: "Meet not found" }, { status: 404 });
  }
  const isCoordinator = (await getMeetCoordinatorAccess(meetId, user.id)).isCoordinator;
  const meetPhase = normalizeMeetPhase(meet.status);
  const meetTeamIds = new Set(meet.meetTeams.map((entry) => entry.teamId));
  const userTeamId = user.teamId;
  const isCoachOnMeetTeam = userTeamId !== null && meetTeamIds.has(userTeamId);
  const hasCoordinatorGrant = meet.lockAccesses.length > 0;
  const allowCoachWithoutLock =
    !isCoordinator &&
    userTeamId !== null &&
    (
      meetPhase === "ATTENDANCE" ||
      (meetPhase === "DRAFT" && isCoachOnMeetTeam && hasCoordinatorGrant)
    );
  if (!allowCoachWithoutLock) {
    try {
      await requireMeetLock(meetId, user.id, user.role);
    } catch (err) {
      const lockError = getMeetLockError(err);
      if (lockError) return NextResponse.json(lockError.body, { status: lockError.status });
      throw err;
    }
  }

  const body = BodySchema.parse(await req.json());
  const changedAt = new Date();
  const attribution = buildMeetStatusAttribution(user, "COACH", changedAt);

  const meetTeams = await db.meetTeam.findMany({
    where: { meetId },
    select: { teamId: true },
  });
  const teamIds = meetTeams.map(t => t.teamId);
  const scopedTeamId = body.teamId && teamIds.includes(body.teamId) ? body.teamId : null;
  if (allowCoachWithoutLock && scopedTeamId !== userTeamId) {
    return NextResponse.json(
      { error: "Coaches may only edit attendance for their own team during Attendance, or during Draft if they have edit access." },
      { status: 403 },
    );
  }
  const scopedTeam = scopedTeamId
    ? await db.team.findUnique({ where: { id: scopedTeamId }, select: { name: true } })
    : null;
  const scopedTeamName = scopedTeam?.name ?? "team";
  const wrestlerWhere = scopedTeamId ? { teamId: scopedTeamId } : { teamId: { in: teamIds } };
  const wrestlers = await db.wrestler.findMany({
    where: wrestlerWhere,
    select: { id: true },
  });
  const wrestlerIds = wrestlers.map(w => w.id);

  if (body.action === "CLEAR") {
    await db.meetWrestlerStatus.deleteMany({ where: { meetId } });
    await logMeetChange(
      meetId,
      user.id,
      scopedTeamId ? `Set ${scopedTeamName} to all coming.` : "Set all to all coming."
    );
    return NextResponse.json({ ok: true });
  }

  const status = body.status ?? "COMING";
  await db.meetWrestlerStatus.deleteMany({ where: { meetId } });
  if (status !== "COMING") {
    await db.meetWrestlerStatus.createMany({
      data: wrestlerIds.map(wrestlerId => ({
        meetId,
        wrestlerId,
        status,
        ...attribution,
      })),
    });
  }
  if (status === "NOT_COMING" && wrestlerIds.length > 0) {
    await deleteBoutsAndRenumber(db, meetId, {
      OR: [
        { redId: { in: wrestlerIds } },
        { greenId: { in: wrestlerIds } },
      ],
    });
  }

  await logMeetChange(
    meetId,
    user.id,
    scopedTeamId
      ? `Set ${scopedTeamName} attendance to ${status.replace(/_/g, " ").toLowerCase()}.`
      : `Set all attendance to ${status.replace(/_/g, " ").toLowerCase()}.`
  );
  return NextResponse.json({ ok: true });
}
