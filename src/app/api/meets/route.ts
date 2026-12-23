import { createHash } from "node:crypto";

import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { parseMeetLocalDateTime } from "@/lib/meetDateTime";
import { MEET_LOCK_TTL_MS } from "@/lib/meetLock";
import { normalizeMeetPhase } from "@/lib/meetPhase";
import { notifyMeetReadyForAttendance } from "@/lib/notifications";
import { requireRole, requireSession } from "@/lib/rbac";

const MeetSchema = z.object({
  requestId: z.string().regex(/^[\da-f]{32}$/i).optional(),
  name: z.string().trim().max(200).refine(
    value => value.length === 0 || value.length >= 2,
    "Meet name must be at least 2 characters.",
  ).optional().default(""),
  date: z.string(),
  attendanceDeadline: z.string().trim().nullable().optional().refine(
    (value) => value == null || value === "" || !Number.isNaN(new Date(value).getTime()),
    "Invalid attendance deadline.",
  ),
  checkinStartAt: z.string().trim().nullable().optional().refine(
    (value) => value == null || value === "" || !Number.isNaN(new Date(value).getTime()),
    "Invalid check-in start time.",
  ),
  checkinDurationMinutes: z.number().int().min(1).max(240).optional().default(30),
  location: z.string().optional(),
  teamIds: z.array(z.string().min(1)).transform(ids => Array.from(new Set(ids))).pipe(z.array(z.string()).min(2).max(5)),
  homeTeamId: z.string().optional(),
  numMats: z.number().int().min(1).max(8).default(4),
  allowSameTeamMatches: z.boolean().default(false),
  sendNotificationsToParents: z.boolean().default(true),
  girlsWrestleGirls: z.boolean().default(true),
  matchesPerWrestler: z.number().int().min(1).max(5).default(2),
  maxMatchesPerWrestler: z.number().int().min(1).max(5).default(5),
  restGap: z.number().int().min(0).max(20).default(4),
  autoPairings: z.boolean().optional().default(true),
  allCoachesHaveLockAccess: z.boolean().optional().default(false),
});

function normalizeOptionalDateTime(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return parseMeetLocalDateTime(trimmed);
}

function formatMeetDate(dateStr: string) {
  const iso = dateStr.slice(0, 10);
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function buildMeetName(
  teamIds: string[],
  teams: { id: string; symbol: string; name: string }[],
  homeTeamId?: string | null,
  date?: string,
) {
  const byId = new Map(teams.map(team => [team.id, team]));
  const ordered: string[] = [];
  const seen = new Set<string>();
  const pushTeam = (id: string) => {
    if (seen.has(id)) return;
    const team = byId.get(id);
    if (!team) return;
    const label = (team.symbol || team.name || "Team").trim();
    if (!label) return;
    ordered.push(label);
    seen.add(id);
  };
  if (homeTeamId) pushTeam(homeTeamId);
  const rest = teamIds.filter(id => id !== homeTeamId);
  const restOrdered = rest
    .map(id => byId.get(id))
    .filter((team): team is { id: string; symbol: string; name: string } => Boolean(team))
    .sort((a, b) => {
      const aLabel = (a.symbol || a.name || "").toLowerCase();
      const bLabel = (b.symbol || b.name || "").toLowerCase();
      if (aLabel < bLabel) return -1;
      if (aLabel > bLabel) return 1;
      return 0;
    });
  restOrdered.forEach(team => pushTeam(team.id));
  const base = ordered.length > 0 ? ordered.join("-") : "Meet";
  if (!date) return base;
  return `${base} ${formatMeetDate(date)}`;
}

const MEET_TEAM_SELECT = {
  teamId: true,
  checkinCompletedAt: true,
  checkinCompletedById: true,
  team: {
    select: {
      id: true,
      name: true,
      symbol: true,
      color: true,
      address: true,
      website: true,
      headCoachId: true,
      numMats: true,
      homeTeamPreferSameMat: true,
      defaultMaxMatchesPerWrestler: true,
      defaultRestGap: true,
      printBoutSheetsInColor: true,
      defaultMaxAgeGapDays: true,
      logoType: true,
    },
  },
} as const;

export async function GET() {
  const { user } = await requireSession();
  const role = user.role;
  const where: {
    deletedAt: null;
    status?: "PUBLISHED";
    meetTeams?: { some: { teamId: string } };
  } = { deletedAt: null };
  if (role === "COACH" || role === "TABLE_WORKER" || role === "PARENT") {
    if (!user.teamId) {
      return NextResponse.json([]);
    }
    where.meetTeams = { some: { teamId: user.teamId } };
    if (role === "TABLE_WORKER" || role === "PARENT") {
      where.status = "PUBLISHED";
    }
  }
  const meets = await db.meet.findMany({
    where,
    orderBy: { date: "desc" },
    include: {
      meetTeams: { select: MEET_TEAM_SELECT },
      homeTeam: { select: { headCoachId: true } },
      coordinatorAccesses: { where: { userId: user.id, revokedAt: null }, select: { userId: true } },
      lockAccesses: { where: { userId: user.id }, select: { userId: true } },
      updatedBy: { select: { username: true } },
    },
  });
  const meetIds = meets.map(meet => meet.id);
  const changes = meetIds.length > 0
    ? await db.meetChange.findMany({
        where: { meetId: { in: meetIds } },
        orderBy: [{ meetId: "asc" }, { createdAt: "desc" }],
        distinct: ["meetId"],
        select: { meetId: true, createdAt: true, actor: { select: { username: true } } },
      })
    : [];
  const lastChangeByMeet = new Map<string, { at: Date; by?: string | null }>(
    changes.map(change => [change.meetId, { at: change.createdAt, by: change.actor.username }]),
  );
  return NextResponse.json(
    meets.map(meet => {
      const { homeTeam, lockAccesses, coordinatorAccesses, ...meetWithoutAccessMeta } = meet;
      const entry = lastChangeByMeet.get(meet.id);
      const coordinatorId = homeTeam?.headCoachId ?? null;
      const isCoordinator = Boolean(coordinatorId) && user.id === coordinatorId;
      const isCoachOnMeetTeam =
        user.role === "COACH" &&
        Boolean(user.teamId) &&
        meetWithoutAccessMeta.meetTeams.some((entry) => entry.teamId === user.teamId);
      const hasCoordinatorGrant = lockAccesses.length > 0;
      const isDraft = normalizeMeetPhase(meetWithoutAccessMeta.status) === "DRAFT";
      const canStartEditing =
        user.role === "ADMIN" || isCoordinator || (isCoachOnMeetTeam && user.teamId === meet.homeTeamId && coordinatorAccesses.length > 0) || (isDraft && isCoachOnMeetTeam && (!coordinatorId || hasCoordinatorGrant));
      const canDelete = user.role === "ADMIN" || isCoordinator;
      return {
        ...meetWithoutAccessMeta,
        canStartEditing,
        canDelete,
        lastChangeAt: entry ? entry.at : null,
        lastChangeBy: entry?.by ?? null,
      };
    }),
  );
}

export async function POST(req: Request) {
  const { user } = await requireRole("COACH");
  const body = await req.json();
  const parsedResult = MeetSchema.safeParse(body);
  if (!parsedResult.success) {
    return NextResponse.json(
      { error: parsedResult.error.issues[0]?.message ?? "Invalid meet input." },
      { status: 400 },
    );
  }
  const parsed = parsedResult.data;
  const checkinStartAt = normalizeOptionalDateTime(parsed.checkinStartAt);
  const creatorTeamId = user.teamId ?? parsed.homeTeamId ?? parsed.teamIds[0];
  if (!creatorTeamId) {
    return NextResponse.json({ error: "Creator must belong to a team" }, { status: 400 });
  }
  if (!parsed.teamIds.includes(creatorTeamId)) {
    return NextResponse.json({ error: "Creator's team must be part of the meet" }, { status: 400 });
  }
  if (parsed.homeTeamId && !parsed.teamIds.includes(parsed.homeTeamId)) {
    return NextResponse.json({ error: "Home team must be part of the meet" }, { status: 400 });
  }
  const homeTeamId = parsed.homeTeamId ?? creatorTeamId;
  const homeTeam = await db.team.findUnique({
    where: { id: homeTeamId },
    select: { headCoachId: true, address: true },
  });
  if (user.role !== "ADMIN" && (!homeTeam?.headCoachId || homeTeam.headCoachId !== user.id)) {
    return NextResponse.json({ error: "Only the home team head coach can create a meet." }, { status: 403 });
  }
  const coordinatorId = homeTeam?.headCoachId ?? null;
  // Scope the creation key to the signed-in user and enforce it with the meet primary key.
  const meetId = parsed.requestId
    ? `meet-${createHash("sha256").update(`${user.id}:${parsed.requestId.toLowerCase()}`).digest("hex")}`
    : undefined;

  const now = new Date();
  const meetTeams = await db.team.findMany({
    where: { id: { in: parsed.teamIds } },
    select: { id: true, symbol: true, name: true },
  });
  const meetName = parsed.name.trim() || buildMeetName(parsed.teamIds, meetTeams, homeTeamId, parsed.date);
  const eligibleLockCoaches = parsed.allCoachesHaveLockAccess ? await db.user.findMany({
    where: {
      role: "COACH",
      teamId: { in: parsed.teamIds },
      ...(coordinatorId ? { id: { not: coordinatorId } } : {}),
    },
    select: { id: true },
  }) : [];

  const data = {
    id: meetId,
    name: meetName,
    date: new Date(parsed.date),
    attendanceDeadline: normalizeOptionalDateTime(parsed.attendanceDeadline),
    checkinStartAt,
    checkinDurationMinutes: parsed.checkinDurationMinutes,
    location: [parsed.location?.trim(), homeTeam?.address].find(Boolean) ?? undefined,
    homeTeamId,
    numMats: parsed.numMats,
    allowSameTeamMatches: parsed.allowSameTeamMatches,
    sendNotificationsToParents: parsed.sendNotificationsToParents,
    girlsWrestleGirls: parsed.girlsWrestleGirls,
    matchesPerWrestler: parsed.matchesPerWrestler,
    maxMatchesPerWrestler: parsed.maxMatchesPerWrestler,
    restGap: parsed.restGap,
    status: "ATTENDANCE",
    updatedById: user.id,
    lockedById: user.id,
    lockedAt: now,
    lockExpiresAt: new Date(now.getTime() + MEET_LOCK_TTL_MS),
    meetTeams: { create: parsed.teamIds.map(teamId => ({ teamId })) },
    meetChanges: { create: { actorId: user.id, message: "Meet created." } },
    lockAccesses: { create: eligibleLockCoaches.map(coach => ({ userId: coach.id })) },
  } satisfies Prisma.MeetUncheckedCreateInput;
  const include = { meetTeams: { select: MEET_TEAM_SELECT } } as const;

  async function createMeet() {
    // The name check and creation must be atomic for independently submitted forms.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await db.$transaction(async tx => {
          if (meetId) {
            const existing = await tx.meet.findUnique({ where: { id: meetId }, include });
            if (existing?.deletedAt) return NextResponse.json({ error: "The meet created by this submission was deleted." }, { status: 409 });
            if (existing) return NextResponse.json({ ...existing, notificationSummary: null });
          }
          const duplicate = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Meet" WHERE "deletedAt" IS NULL AND lower(trim("name")) = lower(${meetName}) LIMIT 1
          `;
          if (duplicate.length > 0) {
            return NextResponse.json({ error: "An active meet already uses this name. Enter a different name for a separate session." }, { status: 409 });
          }
          return tx.meet.create({ data, include });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== "P2034" && !(meetId && error.code === "P2002"))) throw error;
      }
    }
    return NextResponse.json({ error: "Meet creation is busy. Please try again." }, { status: 503 });
  }
  const meet = await createMeet();
  if (meet instanceof NextResponse) return meet;

  let notificationSummary = null;
  if (parsed.sendNotificationsToParents) {
    try {
      notificationSummary = await notifyMeetReadyForAttendance(meet.id, {
        origin: req.headers.get("origin"),
      });
    } catch (error) {
      console.error("Failed to send meet_ready_for_attendance notifications", error);
    }
  }

  return NextResponse.json({
    ...meet,
    notificationSummary,
  });
}
