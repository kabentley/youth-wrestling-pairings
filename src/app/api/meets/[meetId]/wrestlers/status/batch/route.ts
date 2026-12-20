import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { logMeetChange } from "@/lib/meetActivity";
import { getCoachAttendanceEditScopeWithoutLock } from "@/lib/meetAttendanceEditScope";
import { getMeetCoordinatorAccess } from "@/lib/meetCoordinator";
import { getMeetLockError, requireMeetLock } from "@/lib/meetLock";
import { normalizeMeetPhase } from "@/lib/meetPhase";
import { buildCoachSafeStatusAttribution, preserveParentResponseStatus } from "@/lib/meetStatusAttribution";
import { requireRole } from "@/lib/rbac";
import { deleteBoutsAndRenumber } from "@/lib/renumberBouts";

const ChangeSchema = z.object({
  wrestlerId: z.string().min(1),
  status: z.enum(["COMING", "NOT_COMING", "LATE", "EARLY"]).nullable(),
});

const BodySchema = z.object({
  changes: z.array(ChangeSchema).min(1),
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
  const coachAttendanceScopeWithoutLock = getCoachAttendanceEditScopeWithoutLock({
    userRole: user.role,
    meetPhase,
    isCoordinator,
    isCoachOnMeetTeam,
    hasCoordinatorEditAccess: meet.lockAccesses.length > 0,
  });
  if (!coachAttendanceScopeWithoutLock) {
    try {
      await requireMeetLock(meetId, user.id, user.role);
    } catch (err) {
      const lockError = getMeetLockError(err);
      if (lockError) return NextResponse.json(lockError.body, { status: lockError.status });
      throw err;
    }
  }

  const body = BodySchema.parse(await req.json());
  const uniqueChanges = new Map<string, z.infer<typeof ChangeSchema>>();
  for (const change of body.changes) {
    uniqueChanges.set(change.wrestlerId, change);
  }
  const changes = [...uniqueChanges.values()];
  const wrestlerIds = changes.map(change => change.wrestlerId);

  const [wrestlers] = await Promise.all([
    db.wrestler.findMany({
      where: { id: { in: wrestlerIds } },
      select: { id: true, teamId: true },
    }),
  ]);
  if (wrestlers.length !== wrestlerIds.length) {
    return NextResponse.json({ error: "Wrestler not found" }, { status: 404 });
  }
  for (const wrestler of wrestlers) {
    if (!meetTeamIds.has(wrestler.teamId)) {
      return NextResponse.json({ error: "Wrestler not in this meet" }, { status: 400 });
    }
  }
  if (coachAttendanceScopeWithoutLock === "team") {
    const unauthorizedWrestler = wrestlers.find((wrestler) => wrestler.teamId !== userTeamId);
    if (unauthorizedWrestler) {
      return NextResponse.json(
        { error: "Coaches may only edit attendance for their own team during Attendance, or during Draft if they have edit access." },
        { status: 403 },
      );
    }
  }

  await db.$transaction(async tx => {
    const existingStatuses = await tx.meetWrestlerStatus.findMany({
      where: {
        meetId,
        wrestlerId: { in: wrestlerIds },
      },
      select: {
        wrestlerId: true,
        parentResponseStatus: true,
        lastChangedById: true,
        lastChangedByUsername: true,
        lastChangedByRole: true,
        lastChangedSource: true,
        lastChangedAt: true,
      },
    });
    const existingStatusByWrestlerId = new Map(existingStatuses.map((row) => [row.wrestlerId, row]));

    for (const change of changes) {
      if (change.status === null) {
        await tx.meetWrestlerStatus.deleteMany({
          where: { meetId, wrestlerId: change.wrestlerId },
        });
      } else {
        const existingStatus = existingStatusByWrestlerId.get(change.wrestlerId);
        const safeAttribution = buildCoachSafeStatusAttribution(existingStatus);
        const preservedParentResponseStatus = preserveParentResponseStatus(existingStatus);
        await tx.meetWrestlerStatus.upsert({
          where: { meetId_wrestlerId: { meetId, wrestlerId: change.wrestlerId } },
          update: { status: change.status, parentResponseStatus: preservedParentResponseStatus, ...safeAttribution },
          create: { meetId, wrestlerId: change.wrestlerId, status: change.status, parentResponseStatus: preservedParentResponseStatus, ...safeAttribution },
        });
      }
    }

    const explicitNonAttending = changes
      .filter((change) => change.status === null || change.status === "NOT_COMING")
      .map((change) => change.wrestlerId);
    const absentStatuses = await tx.meetWrestlerStatus.findMany({
      where: { meetId, status: { in: ["NOT_COMING"] } },
      select: { wrestlerId: true },
    });
    const absentIds = [...new Set([...explicitNonAttending, ...absentStatuses.map(status => status.wrestlerId)])];
    if (absentIds.length > 0) {
      await deleteBoutsAndRenumber(tx, meetId, {
        OR: [
          { redId: { in: absentIds } },
          { greenId: { in: absentIds } },
        ],
      });
    }
  });

  await logMeetChange(
    meetId,
    user.id,
    `Attendance: updated ${changes.length} wrestler${changes.length === 1 ? "" : "s"}.`,
  );

  return NextResponse.json({ ok: true });
}
