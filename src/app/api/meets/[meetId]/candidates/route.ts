import { NextResponse } from "next/server";
import { z } from "zod";

import { DAYS_PER_YEAR, DEFAULT_MAX_AGE_GAP_DAYS, MAX_MATCHES_PER_WRESTLER } from "@/lib/constants";
import { db } from "@/lib/db";
import { pairingScore, weightPctDiff } from "@/lib/pairingScore";
import { getAuthorizationErrorCode, requireMeetParticipant } from "@/lib/rbac";

const boolFromQuery = z.preprocess((value) => {
  if (typeof value === "string") {
    if (value === "true" || value === "1") return true;
    if (value === "false" || value === "0") return false;
  }
  if (typeof value === "boolean") return value;
  return undefined;
}, z.boolean());

const QuerySchema = z.object({
  wrestlerId: z.string().min(1),

  enforceAgeGap: boolFromQuery.default(true),
  enforceWeightCheck: boolFromQuery.default(true),
  enforceSkillGap: boolFromQuery.default(true),
  enforceExperienceGap: boolFromQuery.default(true),
  firstYearOnlyWithFirstYear: boolFromQuery.default(true),
  allowSameTeamMatches: boolFromQuery.default(false),
  girlsWrestleGirls: boolFromQuery.default(true),
});

function daysBetween(a: Date, b: Date) {
  return Math.abs(Math.round((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24)));
}

export async function GET(req: Request, { params }: { params: Promise<{ meetId: string }> }) {
  const { meetId } = await params;
  let meetTeamIds: Set<string>;
  try {
    ({ meetTeamIds } = await requireMeetParticipant(meetId));
  } catch (error) {
    const code = getAuthorizationErrorCode(error);
    if (code === "UNAUTHORIZED") {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }
    if (code === "FORBIDDEN") {
      return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    }
    if (code === "NOT_FOUND") {
      return NextResponse.json({ error: "Meet not found" }, { status: 404 });
    }
    throw error;
  }
  const url = new URL(req.url);
  const q = QuerySchema.parse(Object.fromEntries(url.searchParams.entries()));
  const teamIds = Array.from(meetTeamIds);
  const [leagueSettings, meet, activeWrestlers, statuses, currentBouts] = await Promise.all([
    db.league.findFirst({
      select: {
        pairingWeightFactor: true,
        pairingAgeFactor: true,
        pairingExperienceFactor: true,
        pairingSkillFactor: true,
        maxAgeGapYears: true,
        maxWeightDiffPct: true,
        maxSkillGap: true,
        maxExperienceGapYears: true,
      },
    }),
    db.meet.findUnique({
      where: { id: meetId },
      select: { matchesPerWrestler: true, maxMatchesPerWrestler: true, deletedAt: true },
    }),
    teamIds.length > 0
      ? db.wrestler.findMany({
          where: { teamId: { in: teamIds }, active: true },
          select: {
            id: true,
            guid: true,
            teamId: true,
            first: true,
            last: true,
            weight: true,
            birthdate: true,
            experienceYears: true,
            skill: true,
            isGirl: true,
            active: true,
          },
        })
      : Promise.resolve([]),
    db.meetWrestlerStatus.findMany({
      where: { meetId },
      select: { wrestlerId: true, status: true },
    }),
    db.bout.findMany({
      where: { meetId },
      select: { redId: true, greenId: true },
    }),
  ]);
  const scoreOptions = leagueSettings ?? undefined;
  if (!meet || meet.deletedAt) return NextResponse.json({ error: "Meet not found" }, { status: 404 });
  const maxMatches = Math.min(
    MAX_MATCHES_PER_WRESTLER,
    Math.max(1, Math.floor(meet.maxMatchesPerWrestler)),
  );
  const statusById = new Map(statuses.map(s => [s.wrestlerId, s.status]));
  const attendingIds = new Set(
    statuses
      .filter(s => s.status === "COMING" || s.status === "LATE" || s.status === "EARLY")
      .map(s => s.wrestlerId)
  );

  const wrestlers = activeWrestlers
    .filter(w => attendingIds.has(w.id))
    .map(w => ({
      id: w.id,
      guid: w.guid,
      teamId: w.teamId,
      first: w.first,
      last: w.last,
      weight: w.weight,
      birthdate: w.birthdate,
      experienceYears: w.experienceYears,
      skill: w.skill,
      isGirl: w.isGirl,
      active: w.active,
      status: statusById.get(w.id) ?? null,
    }));
  const meetWrestlerIds = new Set(activeWrestlers.map((w) => w.id));

  const target = wrestlers.find(w => w.id === q.wrestlerId);
  if (!target) {
    if (!meetWrestlerIds.has(q.wrestlerId)) {
      return NextResponse.json({ error: "wrestler not in this meet" }, { status: 404 });
    }
    const explicitStatus = statusById.get(q.wrestlerId) ?? null;
    if (explicitStatus === null || explicitStatus === "NOT_COMING") {
      return NextResponse.json({ error: "wrestler is not marked coming" }, { status: 400 });
    }
  }
  if (!target) return NextResponse.json({ error: "wrestler not in this meet" }, { status: 404 });

  const currentOpponentIds = new Set<string>();
  const matchCounts = new Map<string, number>();
  for (const b of currentBouts) {
    matchCounts.set(b.redId, (matchCounts.get(b.redId) ?? 0) + 1);
    matchCounts.set(b.greenId, (matchCounts.get(b.greenId) ?? 0) + 1);
    if (b.redId === target.id) {
      currentOpponentIds.add(b.greenId);
    } else if (b.greenId === target.id) {
      currentOpponentIds.add(b.redId);
    }
  }

  const limits = {
    age: leagueSettings?.maxAgeGapYears ?? DEFAULT_MAX_AGE_GAP_DAYS / DAYS_PER_YEAR,
    weight: leagueSettings?.maxWeightDiffPct ?? 10,
    skill: leagueSettings?.maxSkillGap ?? null,
    experience: leagueSettings?.maxExperienceGapYears ?? null,
  };
  const maxAgeGapDays = Math.round(limits.age * DAYS_PER_YEAR);
  const rows = [];
  for (const opp of wrestlers) {
    if (opp.id === target.id) continue;
    const oppMatchCount = matchCounts.get(opp.id) ?? 0;
    if (oppMatchCount >= maxMatches) continue;
    if (currentOpponentIds.has(opp.id)) continue;

    if (!q.allowSameTeamMatches && opp.teamId === target.teamId) continue;
    const ageGapDays = daysBetween(target.birthdate, opp.birthdate);
    const wPct = weightPctDiff(target.weight, opp.weight);
    const skillGap = Math.abs(target.skill - opp.skill);
    const experienceGap = Math.abs(target.experienceYears - opp.experienceYears);
    const checks = [
      { enabled: q.enforceAgeGap, exceeded: ageGapDays > maxAgeGapDays },
      { enabled: q.enforceWeightCheck, exceeded: wPct > limits.weight },
      { enabled: q.enforceSkillGap, exceeded: limits.skill !== null && skillGap > limits.skill },
      { enabled: q.enforceExperienceGap, exceeded: limits.experience !== null && experienceGap > limits.experience },
      { enabled: q.firstYearOnlyWithFirstYear, exceeded: (target.experienceYears <= 0) !== (opp.experienceYears <= 0) },
      { enabled: q.girlsWrestleGirls, exceeded: opp.isGirl !== target.isGirl },
    ];
    if (checks.some(check => check.enabled && check.exceeded)) continue;

    const scored = pairingScore(target, opp, scoreOptions ?? undefined);

    rows.push({
      opponent: opp,
      score: scored.score,
      rankingScore: scored.rankingScore,
      details: scored.details,
    });
  }

  rows.sort((a, b) => a.rankingScore - b.rankingScore);

  return NextResponse.json({
    target,
    limits,
    candidates: rows,
  });
}
