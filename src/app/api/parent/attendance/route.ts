import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { normalizeMeetPhase } from "@/lib/meetPhase";
import { requireSession } from "@/lib/rbac";
import { getUserDisplayName } from "@/lib/userName";

type ParentAttendanceStatus = "COMING" | "NOT_COMING" | null;

function normalizeParentAttendanceStatus(status?: string | null): ParentAttendanceStatus {
  if (status === "NOT_COMING" || status === "ABSENT") return "NOT_COMING";
  if (status === "COMING" || status === "LATE" || status === "EARLY") return "COMING";
  return null;
}

export async function GET() {
  const { userId, user } = await requireSession();

  const [childLinks, parentTeam] = await Promise.all([
    db.userChild.findMany({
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
    }),
    user.teamId
      ? db.team.findUnique({
          where: { id: user.teamId },
          select: { headCoach: { select: { firstName: true, lastName: true, username: true } } },
        })
      : Promise.resolve(null),
  ]);
  if (childLinks.length === 0) {
    return NextResponse.json({ meets: [] });
  }

  const childWrestlers = childLinks.map((entry) => entry.wrestler);
  const childIds = childWrestlers.map((wrestler) => wrestler.id);
  const childTeamIds = Array.from(new Set(childWrestlers.map((wrestler) => wrestler.teamId)));
  if (childTeamIds.length === 0) {
    return NextResponse.json({ meets: [] });
  }

  const meets = await db.meet.findMany({
    where: {
      deletedAt: null,
      status: { in: ["ATTENDANCE", "CREATED", "DRAFT"] },
      meetTeams: { some: { teamId: { in: childTeamIds } } },
    },
    select: {
      id: true,
      name: true,
      date: true,
      location: true,
      status: true,
      attendanceDeadline: true,
      checkinStartAt: true,
      checkinDurationMinutes: true,
      homeTeam: {
        select: {
          name: true,
          symbol: true,
          address: true,
          headCoach: { select: { firstName: true, lastName: true, username: true } },
        },
      },
      meetTeams: { select: { teamId: true } },
      wrestlerStatuses: {
        where: { wrestlerId: { in: childIds } },
        select: { wrestlerId: true, status: true },
      },
    },
    orderBy: [{ date: "asc" }],
  });

  if (meets.length === 0) {
    return NextResponse.json({ meets: [] });
  }

  const headCoachName = parentTeam?.headCoach ? getUserDisplayName(parentTeam.headCoach) : null;

  return NextResponse.json({
    meets: meets.map((meet) => {
      const meetTeamIds = new Set(meet.meetTeams.map((entry) => entry.teamId));
      const statusMap = new Map(
        meet.wrestlerStatuses.map((entry) => [entry.wrestlerId, normalizeParentAttendanceStatus(entry.status)]),
      );
      const meetChildren = childWrestlers
        .filter((wrestler) => meetTeamIds.has(wrestler.teamId))
        .sort((a, b) => {
          const lastCompare = a.last.localeCompare(b.last);
          if (lastCompare !== 0) return lastCompare;
          return a.first.localeCompare(b.first);
        });
      const children = meetChildren.map((wrestler) => ({
        id: wrestler.id,
        first: wrestler.first,
        last: wrestler.last,
        attendanceStatus: statusMap.get(wrestler.id) ?? null,
      }));
      const homeTeamLabel = meet.homeTeam ? `${meet.homeTeam.name} (${meet.homeTeam.symbol})`.trim() : null;
      return {
        id: meet.id,
        name: meet.name,
        date: meet.date,
        location: meet.location ?? meet.homeTeam?.address ?? null,
        homeTeam: homeTeamLabel,
        headCoachName,
        status: normalizeMeetPhase(meet.status),
        attendanceDeadline: meet.attendanceDeadline,
        checkinStartAt: meet.checkinStartAt,
        checkinDurationMinutes: meet.checkinDurationMinutes,
        canEditAttendance: normalizeMeetPhase(meet.status) === "ATTENDANCE",
        children,
      };
    }),
  });
}
