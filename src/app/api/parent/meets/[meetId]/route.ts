import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { normalizeMeetPhase } from "@/lib/meetPhase";
import { requireSession } from "@/lib/rbac";

type ParentAttendanceStatus = "COMING" | "NOT_COMING" | null;

function normalizeParentAttendanceStatus(status?: string | null): ParentAttendanceStatus {
  if (status === "NOT_COMING" || status === "ABSENT") return "NOT_COMING";
  if (status === "COMING" || status === "LATE" || status === "EARLY") return "COMING";
  return null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ meetId: string }> },
) {
  const { meetId } = await params;
  const { userId } = await requireSession();

  const childLinks = await db.userChild.findMany({
    where: { userId },
    select: {
      wrestler: {
        select: {
          id: true,
          first: true,
          last: true,
          teamId: true,
          team: { select: { name: true, symbol: true, color: true } },
        },
      },
    },
  });
  if (childLinks.length === 0) {
    return NextResponse.json({ error: "No linked wrestlers." }, { status: 404 });
  }

  const linkedWrestlers = childLinks.map((c) => c.wrestler);
  const childIds = linkedWrestlers.map((w) => w.id);
  const teamIds = Array.from(new Set(linkedWrestlers.map((w) => w.teamId)));
  const meet = await db.meet.findFirst({
    where: {
      id: meetId,
      deletedAt: null,
      OR: [
        { meetTeams: { some: { teamId: { in: teamIds } } } },
        { bouts: { some: { OR: [{ redId: { in: childIds } }, { greenId: { in: childIds } }] } } },
      ],
    },
    select: {
      id: true,
      name: true,
      date: true,
      attendanceDeadline: true,
      checkinStartAt: true,
      checkinDurationMinutes: true,
      status: true,
      location: true,
      homeTeam: { select: { name: true, symbol: true, address: true } },
      meetTeams: { select: { teamId: true } },
      wrestlerStatuses: {
        where: { wrestlerId: { in: childIds } },
        select: { wrestlerId: true, status: true },
      },
    },
  });
  if (!meet) return NextResponse.json({ error: "Meet not found." }, { status: 404 });

  const meetTeamIds = new Set(meet.meetTeams.map((entry) => entry.teamId));
  const wrestlers = linkedWrestlers
    .filter((wrestler) => meetTeamIds.has(wrestler.teamId))
    .sort((a, b) => {
      const lastCompare = a.last.localeCompare(b.last);
      if (lastCompare !== 0) return lastCompare;
      return a.first.localeCompare(b.first);
    });
  const statusMap = new Map(meet.wrestlerStatuses.map((entry) => [entry.wrestlerId, normalizeParentAttendanceStatus(entry.status)]));
  const location = meet.location ?? (meet.homeTeam ? meet.homeTeam.address : null);
  const homeTeamLabel = meet.homeTeam ? `${meet.homeTeam.name} (${meet.homeTeam.symbol})`.trim() : null;
  const canEditAttendance = normalizeMeetPhase(meet.status) === "ATTENDANCE";

  return NextResponse.json({
    id: meet.id,
    name: meet.name,
    date: meet.date,
    attendanceDeadline: meet.attendanceDeadline,
    checkinStartAt: meet.checkinStartAt,
    checkinDurationMinutes: meet.checkinDurationMinutes,
    status: meet.status,
    location,
    homeTeam: homeTeamLabel,
    canEditAttendance,
    children: wrestlers.map((wrestler) => ({
      id: wrestler.id,
      first: wrestler.first,
      last: wrestler.last,
      teamName: wrestler.team.name,
      teamSymbol: wrestler.team.symbol,
      teamColor: wrestler.team.color,
      attendanceStatus: statusMap.get(wrestler.id) ?? null,
    })),
  });
}
