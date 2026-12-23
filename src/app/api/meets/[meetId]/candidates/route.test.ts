import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireMeetParticipant: vi.fn(),
  leagueFindFirst: vi.fn(),
  meetFindUnique: vi.fn(),
  meetTeamFindMany: vi.fn(),
  wrestlerFindMany: vi.fn(),
  statusFindMany: vi.fn(),
  boutFindMany: vi.fn(),
}));

vi.mock("@/lib/constants", async () => import("../../../../../lib/constants"));
vi.mock("@/lib/pairingScore", async () => import("../../../../../lib/pairingScore"));

vi.mock("@/lib/rbac", () => ({
  requireMeetParticipant: mocks.requireMeetParticipant,
  getAuthorizationErrorCode: (error: unknown) => {
    if (!(error instanceof Error)) return null;
    if (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN" || error.message === "NOT_FOUND") {
      return error.message;
    }
    return null;
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    league: {
      findFirst: mocks.leagueFindFirst,
    },
    meet: {
      findUnique: mocks.meetFindUnique,
    },
    meetTeam: {
      findMany: mocks.meetTeamFindMany,
    },
    wrestler: {
      findMany: mocks.wrestlerFindMany,
    },
    meetWrestlerStatus: {
      findMany: mocks.statusFindMany,
    },
    bout: {
      findMany: mocks.boutFindMany,
    },
  },
}));

import { GET } from "./route";

function makeWrestler(overrides: Partial<{
  id: string;
  guid: string;
  teamId: string;
  first: string;
  last: string;
  weight: number;
  birthdate: Date;
  experienceYears: number;
  skill: number;
  isGirl: boolean;
  active: boolean;
}>) {
  return {
    id: "w-1",
    guid: "guid-1",
    teamId: "team-a",
    first: "Alex",
    last: "Smith",
    weight: 60,
    birthdate: new Date("2017-01-01T00:00:00.000Z"),
    experienceYears: 2,
    skill: 3,
    isGirl: false,
    active: true,
    ...overrides,
  };
}

describe("GET /api/meets/[meetId]/candidates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireMeetParticipant.mockResolvedValue({
      meetTeamIds: new Set(["team-a", "team-b"]),
    });
    mocks.leagueFindFirst.mockResolvedValue({
      pairingWeightFactor: 1,
      pairingAgeFactor: 1,
      pairingExperienceFactor: 4,
      pairingSkillFactor: 15,
      maxAgeGapYears: 1,
      maxWeightDiffPct: 10,
      maxSkillGap: 2,
      maxExperienceGapYears: 2,
    });
    mocks.meetFindUnique.mockResolvedValue({
      matchesPerWrestler: 2,
      maxMatchesPerWrestler: 2,
      deletedAt: null,
    });
    mocks.boutFindMany.mockResolvedValue([]);
  });

  it("queries active wrestlers directly without meetTeam/Team includes, filters bouts, and sorts candidates", async () => {
    const target = makeWrestler({ id: "w-target", guid: "g-t", teamId: "team-a", first: "Target", weight: 60, skill: 3 });
    const closerOpp = makeWrestler({ id: "w-close", guid: "g-c", teamId: "team-b", first: "Close", weight: 60, skill: 3 });
    const fartherOpp = makeWrestler({ id: "w-far", guid: "g-f", teamId: "team-b", first: "Far", weight: 64, skill: 4 });
    const alreadyMatched = makeWrestler({ id: "w-matched", guid: "g-m", teamId: "team-b", first: "Matched", weight: 60, skill: 3 });
    const maxedOut = makeWrestler({ id: "w-maxed", guid: "g-x", teamId: "team-b", first: "Maxed", weight: 60, skill: 3 });
    const extra = makeWrestler({ id: "w-extra", guid: "g-e", teamId: "team-a", first: "Extra", weight: 60, skill: 3 });

    mocks.wrestlerFindMany.mockResolvedValue([target, closerOpp, fartherOpp, alreadyMatched, maxedOut, extra]);
    mocks.statusFindMany.mockResolvedValue([
      { wrestlerId: "w-target", status: "COMING" },
      { wrestlerId: "w-close", status: "COMING" },
      { wrestlerId: "w-far", status: "LATE" },
      { wrestlerId: "w-matched", status: "COMING" },
      { wrestlerId: "w-maxed", status: "COMING" },
      { wrestlerId: "w-extra", status: "EARLY" },
    ]);
    mocks.boutFindMany.mockResolvedValue([
      { redId: "w-target", greenId: "w-matched" },
      { redId: "w-maxed", greenId: "w-extra" },
      { redId: "w-maxed", greenId: "w-far" },
    ]);

    const res = await GET(
      new Request("http://localhost/api/meets/meet-1/candidates?wrestlerId=w-target"),
      { params: Promise.resolve({ meetId: "meet-1" }) },
    );

    expect(res.status).toBe(200);
    expect(mocks.meetTeamFindMany).not.toHaveBeenCalled();
    expect(mocks.wrestlerFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.wrestlerFindMany).toHaveBeenCalledWith({
      where: { teamId: { in: ["team-a", "team-b"] }, active: true },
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
    });

    const body = await res.json();
    expect(body.target.id).toBe("w-target");
    expect(body.candidates.map((row: { opponent: { id: string } }) => row.opponent.id)).toEqual([
      "w-close",
      "w-far",
    ]);
    expect(body.candidates[0].rankingScore).toBeLessThanOrEqual(body.candidates[1].rankingScore);
  });

  it("returns 400 when target wrestler is in the meet but not marked coming", async () => {
    mocks.wrestlerFindMany.mockResolvedValue([makeWrestler({ id: "w-target" })]);
    mocks.statusFindMany.mockResolvedValue([{ wrestlerId: "w-target", status: "NOT_COMING" }]);

    const res = await GET(
      new Request("http://localhost/api/meets/meet-1/candidates?wrestlerId=w-target"),
      { params: Promise.resolve({ meetId: "meet-1" }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "wrestler is not marked coming" });
  });

  it("returns 400 when target wrestler has no attendance status", async () => {
    mocks.wrestlerFindMany.mockResolvedValue([makeWrestler({ id: "w-target" })]);
    mocks.statusFindMany.mockResolvedValue([]);

    const res = await GET(
      new Request("http://localhost/api/meets/meet-1/candidates?wrestlerId=w-target"),
      { params: Promise.resolve({ meetId: "meet-1" }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "wrestler is not marked coming" });
  });

  it("returns 404 when target wrestler is not in the meet", async () => {
    mocks.wrestlerFindMany.mockResolvedValue([makeWrestler({ id: "w-other" })]);
    mocks.statusFindMany.mockResolvedValue([]);

    const res = await GET(
      new Request("http://localhost/api/meets/meet-1/candidates?wrestlerId=w-missing"),
      { params: Promise.resolve({ meetId: "meet-1" }) },
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "wrestler not in this meet" });
  });
});
