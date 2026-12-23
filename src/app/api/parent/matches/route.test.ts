import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  userFindUnique: vi.fn(),
  userChildFindMany: vi.fn(),
  boutFindMany: vi.fn(),
  meetWrestlerStatusFindMany: vi.fn(),
  meetFindMany: vi.fn(),
  wrestlerFindMany: vi.fn(),
}));

vi.mock("@/lib/meetPhase", async () => import("../../../../lib/meetPhase"));
vi.mock("@/lib/userName", async () => import("../../../../lib/userName"));

vi.mock("@/lib/rbac", () => ({
  requireSession: mocks.requireSession,
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: mocks.userFindUnique,
    },
    userChild: {
      findMany: mocks.userChildFindMany,
    },
    bout: {
      findMany: mocks.boutFindMany,
    },
    meetWrestlerStatus: {
      findMany: mocks.meetWrestlerStatusFindMany,
    },
    meet: {
      findMany: mocks.meetFindMany,
    },
    wrestler: {
      findMany: mocks.wrestlerFindMany,
    },
  },
}));

import { GET } from "./route";

function makeChild(overrides: Partial<{ id: string; guid: string; first: string; last: string; teamId: string }>) {
  return {
    wrestler: {
      id: "child-1",
      guid: "guid-child-1",
      first: "Sam",
      last: "Parent",
      teamId: "team-a",
      birthdate: new Date("2017-01-01T00:00:00.000Z"),
      weight: 60,
      experienceYears: 2,
      team: { name: "Alpha", symbol: "ALP", color: "#112233" },
      ...overrides,
    },
  };
}

function makeMeet(id: string, date: Date, teamId = "team-a") {
  return {
    id,
    name: `Meet ${id}`,
    date,
    resultsCompletedAt: null,
    location: "Main Gym",
    status: "PUBLISHED",
    attendanceDeadline: null,
    checkinStartAt: null,
    checkinDurationMinutes: null,
    homeTeamId: teamId,
    numMats: 2,
    meetTeams: [{ teamId, checkinCompletedAt: null }],
  };
}

describe("GET /api/parent/matches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSession.mockResolvedValue({ userId: "parent-1" });
    mocks.userFindUnique.mockResolvedValue({
      id: "parent-1",
      firstName: "Pat",
      lastName: "Parent",
      username: "pat",
      role: "PARENT",
      teamId: "team-a",
      staffMatNumber: null,
    });
    mocks.meetWrestlerStatusFindMany.mockResolvedValue([]);
    mocks.meetFindMany.mockResolvedValue([]);
    mocks.wrestlerFindMany.mockResolvedValue([]);
  });

  it("skips wrestler.findMany when children have no bouts", async () => {
    const futureMeet = makeMeet("meet-1", new Date("2099-01-01T00:00:00.000Z"));
    mocks.userChildFindMany.mockResolvedValue([makeChild({ id: "child-1" })]);
    mocks.boutFindMany.mockResolvedValue([]);
    mocks.meetFindMany.mockResolvedValue([futureMeet]);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(mocks.wrestlerFindMany).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.meets).toHaveLength(1);
    expect(body.meets[0].matches).toEqual([]);
    expect(body.pastMatches).toEqual([]);
  });

  it("skips wrestler.findMany for sibling-vs-sibling bouts and formats opponents from children", async () => {
    const meet = makeMeet("meet-1", new Date("2099-01-01T00:00:00.000Z"));
    mocks.userChildFindMany.mockResolvedValue([
      makeChild({ id: "child-1", guid: "g-1", first: "Sam", last: "Lee" }),
      makeChild({ id: "child-2", guid: "g-2", first: "Max", last: "Lee" }),
    ]);
    mocks.boutFindMany.mockResolvedValue([
      {
        id: "bout-1",
        meetId: "meet-1",
        redId: "child-1",
        greenId: "child-2",
        mat: 1,
        order: 1,
        resultWinnerId: null,
        resultType: null,
        resultScore: null,
        resultPeriod: null,
        resultTime: null,
        meet,
      },
    ]);
    mocks.meetFindMany.mockResolvedValue([meet]);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(mocks.wrestlerFindMany).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.meets[0].matches).toEqual([
      expect.objectContaining({
        boutId: "bout-1",
        childId: "child-1",
        corner: "red",
        opponentId: "child-2",
        opponentName: "Max Lee",
        opponentTeam: "ALP",
        opponentTeamColor: "#112233",
      }),
      expect.objectContaining({
        boutId: "bout-1",
        childId: "child-2",
        corner: "green",
        opponentId: "child-1",
        opponentName: "Sam Lee",
        opponentTeam: "ALP",
        opponentTeamColor: "#112233",
      }),
    ]);
  });

  it("queries wrestler.findMany only with non-child opponent IDs and populates meets and pastMatches", async () => {
    const futureMeet = makeMeet("meet-future", new Date("2099-01-01T00:00:00.000Z"));
    const pastMeet = makeMeet("meet-past", new Date("2020-01-01T00:00:00.000Z"));
    mocks.userChildFindMany.mockResolvedValue([
      makeChild({ id: "child-1", guid: "g-1", first: "Sam", last: "Lee" }),
    ]);
    mocks.boutFindMany.mockResolvedValue([
      {
        id: "bout-past",
        meetId: "meet-past",
        redId: "opp-1",
        greenId: "child-1",
        mat: 1,
        order: 2,
        resultWinnerId: "child-1",
        resultType: "DEC",
        resultScore: "6-2",
        resultPeriod: null,
        resultTime: null,
        meet: pastMeet,
      },
      {
        id: "bout-future",
        meetId: "meet-future",
        redId: "child-1",
        greenId: "opp-2",
        mat: 2,
        order: 1,
        resultWinnerId: null,
        resultType: null,
        resultScore: null,
        resultPeriod: null,
        resultTime: null,
        meet: futureMeet,
      },
    ]);
    mocks.meetFindMany.mockResolvedValue([futureMeet]);
    mocks.wrestlerFindMany.mockResolvedValue([
      { id: "opp-1", first: "Jordan", last: "Roe", teamId: "team-b", team: { name: "Beta", symbol: "BET", color: "#aa0000" } },
      { id: "opp-2", first: "Casey", last: "Doe", teamId: "team-c", team: { name: "Gamma", symbol: "GAM", color: "#00aa00" } },
    ]);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(mocks.wrestlerFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.wrestlerFindMany).toHaveBeenCalledWith({
      where: { id: { in: ["opp-1", "opp-2"] } },
      select: { id: true, first: true, last: true, teamId: true, team: { select: { name: true, symbol: true, color: true } } },
    });

    const body = await res.json();
    expect(body.meets.map((entry: { meet: { id: string } }) => entry.meet.id)).toEqual([
      "meet-past",
      "meet-future",
    ]);
    expect(body.meets[0].matches[0]).toEqual(
      expect.objectContaining({
        boutId: "bout-past",
        childId: "child-1",
        corner: "green",
        opponentId: "opp-1",
        opponentName: "Jordan Roe",
        opponentTeam: "BET",
        opponentTeamColor: "#aa0000",
      }),
    );
    expect(body.meets[1].matches[0]).toEqual(
      expect.objectContaining({
        boutId: "bout-future",
        childId: "child-1",
        corner: "red",
        opponentId: "opp-2",
        opponentName: "Casey Doe",
        opponentTeam: "GAM",
        opponentTeamColor: "#00aa00",
      }),
    );
    expect(body.pastMatches).toHaveLength(1);
    expect(body.pastMatches[0]).toEqual(
      expect.objectContaining({
        boutId: "bout-past",
        meetId: "meet-past",
        meetName: "Meet meet-past",
        opponentId: "opp-1",
        opponentName: "Jordan Roe",
      }),
    );
  });
});
