import { beforeEach, describe, expect, it, vi } from "vitest";

import { generatePairingsForMeet } from "./generatePairings";
import { generateScratchPairingsForMeet } from "./generateScratchPairings";

const db = vi.hoisted(() => ({
  league: { findFirst: vi.fn() },
  meetTeam: { findMany: vi.fn() },
  meetWrestlerStatus: { findMany: vi.fn() },
  meetRejectedPair: { findMany: vi.fn() },
  bout: { findMany: vi.fn(), createMany: vi.fn() },
}));
vi.mock("./db", () => ({ db }));

beforeEach(() => {
  vi.clearAllMocks();
  db.meetTeam.findMany.mockResolvedValue([1, 2].map(n => ({ team: {
    id: `t${n}`, name: `Team ${n}`, symbol: `T${n}`,
    wrestlers: [{ id: `w${n}`, teamId: `t${n}`, first: "Test", last: String(n), active: true,
      birthdate: new Date("2016-01-01"), weight: 60, isGirl: false, skill: n === 1 ? 2 : 4, experienceYears: n === 1 ? 1 : 4 }],
  } })));
  db.meetWrestlerStatus.findMany.mockResolvedValue([1, 2].map(n => ({ wrestlerId: `w${n}`, status: "COMING" })));
  db.bout.findMany.mockResolvedValue([]);
  db.meetRejectedPair.findMany.mockResolvedValue([]);
  db.bout.createMany.mockResolvedValue({ count: 1 });
});

const settings = { maxAgeGapDays: 365, maxWeightDiffPct: 10, firstYearOnlyWithFirstYear: false, allowSameTeamMatches: false, girlsWrestleGirls: true, matchesPerWrestler: 1, targetDeficits: { w1: 1, w2: 1 } };
describe.each([
  ["automatic", generatePairingsForMeet],
  ["scratch replacements", generateScratchPairingsForMeet],
] as const)("%s", (_name, generate) => {
  it.each([
    [null, null, 1], [2, 3, 1], [1, null, 0], [null, 2, 0], [0, null, 0], [null, 0, 0],
  ])("skill limit %s / experience limit %s creates %s bouts", async (maxSkillGap, maxExperienceGapYears, expected) => {
    db.league.findFirst.mockResolvedValue({ maxSkillGap, maxExperienceGapYears });
    const result = await generate("meet", settings);
    expect(result.created).toBe(expected);
  });
  it("zero allows wrestlers with equal levels", async () => {
    const teams = await db.meetTeam.findMany();
    teams[1].team.wrestlers[0].skill = 2;
    teams[1].team.wrestlers[0].experienceYears = 1;
    db.league.findFirst.mockResolvedValue({ maxSkillGap: 0, maxExperienceGapYears: 0 });
    expect((await generate("meet", settings)).created).toBe(1);
  });
});
