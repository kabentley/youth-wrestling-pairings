import { afterEach, describe, expect, it, vi } from "vitest";

import { pairingScore } from "./pairingScore";

afterEach(() => vi.unstubAllEnvs());

const francesca = { weight: 52, birthdate: new Date("2017-04-27"), experienceYears: 3, skill: 1 };
const harper = { weight: 58, birthdate: new Date("2016-11-11"), experienceYears: 3, skill: 1 };
describe("pairing formula", () => {
  it("uses configurable multipliers, including zero", () => {
    const opponent = { ...harper, experienceYears: 5, skill: 3 };
    const zero = { pairingWeightFactor: 0, pairingAgeFactor: 0, pairingExperienceFactor: 0, pairingSkillFactor: 0 };
    expect(pairingScore(francesca, opponent, zero).rankingScore).toBe(0);
    expect(pairingScore(francesca, opponent, { ...zero, pairingSkillFactor: 2.5 }).rankingScore).toBe(5);
    expect(pairingScore(francesca, opponent, { ...zero, pairingExperienceFactor: 3 }).rankingScore).toBe(6);
    expect(pairingScore(francesca, opponent, { ...zero, pairingWeightFactor: 2 }).rankingScore).toBeCloseTo(2 * 600 / 52);
    const ageOnly = pairingScore(francesca, opponent, { ...zero, pairingAgeFactor: 2 });
    expect(ageOnly.rankingScore).toBeGreaterThan(0);
    expect(ageOnly.rankingScore).toBeCloseTo(2 * pairingScore(francesca, opponent, { ...zero, pairingAgeFactor: 1 }).rankingScore);
  });
  it("scores Glenn's example and preserves reversed-bout symmetry", () => {
    const score = pairingScore(francesca, harper).score;
    expect(Math.abs(score)).toBeCloseTo(11.995995785 / 3);
    expect(pairingScore(francesca, harper).rankingScore).toBeCloseTo(11.995995785);
    expect(pairingScore(harper, francesca).score).toBeCloseTo(-score);
  });

  it("adds absolute differences without cancellation", () => {
    const opponent = { ...francesca, weight: 57.2, experienceYears: 1, skill: 2 };
    const result = pairingScore(francesca, opponent);
    expect(result.rankingScore).toBeCloseTo(33);
    expect(result.score).toBeCloseTo(-11);
    const reverse = pairingScore(opponent, francesca);
    expect(reverse.score).toBeCloseTo(11);
    expect(reverse.rankingScore).toBeCloseTo(33);
  });

  it.each(["production", "development"] as const)("uses the configured weights in %s", mode => {
    vi.stubEnv("NODE_ENV", mode);
    const score = pairingScore(francesca, harper, { pairingWeightFactor: 2, pairingAgeFactor: 0 });
    expect(score.rankingScore).toBeCloseTo(1200 / 52);
    expect(score.score).toBeCloseTo(-400 / 52);
  });
});
