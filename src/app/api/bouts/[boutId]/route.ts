import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { logMeetChange } from "@/lib/meetActivity";
import { formatWrestlerLabel } from "@/lib/meetChangeFormat";
import { getMeetLockError, requireMeetLock } from "@/lib/meetLock";
import { normalizePair, pairKey } from "@/lib/pairKey";
import { requireRole } from "@/lib/rbac";

export async function DELETE(_req: Request, { params }: { params: Promise<{ boutId: string }> }) {
  const { boutId } = await params;
  const { user } = await requireRole("COACH");

  const bout = await db.bout.findUnique({
    where: { id: boutId },
    select: {
      id: true,
      meetId: true,
      redId: true,
      greenId: true,
    },
  });
  if (!bout) return NextResponse.json({ error: "Bout not found" }, { status: 404 });

  try {
    await requireMeetLock(bout.meetId, user.id, user.role);
  } catch (err) {
    const lockError = getMeetLockError(err);
    if (lockError) return NextResponse.json(lockError.body, { status: lockError.status });
    throw err;
  }

  const [wrestlerAId, wrestlerBId] = normalizePair(bout.redId, bout.greenId);
  const key = pairKey(bout.redId, bout.greenId);
  const rejectedPairMeta = await db.$transaction(async (tx) => {
    await tx.bout.delete({ where: { id: boutId } });
    return tx.meetRejectedPair.upsert({
      where: { meetId_pairKey: { meetId: bout.meetId, pairKey: key } },
      update: { createdById: user.id },
      create: {
        meetId: bout.meetId,
        pairKey: key,
        wrestlerAId,
        wrestlerBId,
        createdById: user.id,
      },
      select: {
        pairKey: true,
        createdAt: true,
      },
    });
  });
  const [wrestlers, creatorTeam] = await Promise.all([
    db.wrestler.findMany({
      where: { id: { in: [bout.redId, bout.greenId] } },
      select: { id: true, first: true, last: true, teamId: true, team: { select: { symbol: true } } },
    }),
    user.teamId
      ? db.team.findUnique({ where: { id: user.teamId }, select: { color: true } })
      : Promise.resolve(null),
  ]);
  const wrestlerA = wrestlers.find(w => w.id === wrestlerAId);
  const wrestlerB = wrestlers.find(w => w.id === wrestlerBId);
  const rejectedPair = {
    pairKey: rejectedPairMeta.pairKey,
    createdAt: rejectedPairMeta.createdAt,
    createdBy: {
      username: user.username,
      teamId: user.teamId,
      team: creatorTeam ? { color: creatorTeam.color } : null,
    },
    wrestlerA: wrestlerA ? { first: wrestlerA.first, last: wrestlerA.last, teamId: wrestlerA.teamId } : null,
    wrestlerB: wrestlerB ? { first: wrestlerB.first, last: wrestlerB.last, teamId: wrestlerB.teamId } : null,
  };
  const red = wrestlers.find(w => w.id === bout.redId);
  const green = wrestlers.find(w => w.id === bout.greenId);
  const redName = formatWrestlerLabel(red) ?? "wrestler 1";
  const greenName = formatWrestlerLabel(green) ?? "wrestler 2";
  await logMeetChange(bout.meetId, user.id, `Removed match for ${redName} with ${greenName}.`);
  return NextResponse.json({ ok: true, removedBoutId: bout.id, rejectedPair });
}
