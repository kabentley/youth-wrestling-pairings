import { DAYS_PER_YEAR } from "./constants";

const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Keep displayed deltas near the scale of existing bout scores.
const DISPLAY_SCALE = 1 / 3;

export type PairingInput = {
  weight: number;
  birthdate: Date;
  experienceYears: number;
  skill: number;
};

export type PairingScoreDetails = {
  wDiff: number;
  wPct: number;
  ageGapDays: number;
  expGap: number;
  skillGap: number;
  allowancePct: number;
  effectiveWeightPct: number;
};

export type PairingScoreOptions = {
  pairingWeightFactor?: number;
  pairingAgeFactor?: number;
  pairingExperienceFactor?: number;
  pairingSkillFactor?: number;
};

/**
 * Signed day gap: positive when `b` is younger than `a`.
 */
export function signedAgeGapDays(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

/**
 * Symmetric weight difference as a percentage of the lighter wrestler.
 */
export function weightPctDiff(a: number, b: number) {
  const diff = Math.abs(a - b);
  const base = Math.min(a, b);
  return base <= 0 ? 999 : (100 * diff) / base;
}

/**
 * Returns a signed fairness score from wrestler A's perspective.
 *
 * Sign: positive means A has the advantage; negative means B has the advantage.
 * Ranking uses the sum of weighted absolute differences. The displayed score
 * scales that magnitude and takes its sign from the weighted signed differences.
 */
export function pairingScore(a: PairingInput, b: PairingInput, options?: PairingScoreOptions) {
  const wDiff = b.weight - a.weight;
  const wPct = weightPctDiff(a.weight, b.weight);
  const ageGapDays = signedAgeGapDays(a.birthdate, b.birthdate);
  const expGap = b.experienceYears - a.experienceYears;
  const skillGap = b.skill - a.skill;

  const base = Math.min(a.weight, b.weight);
  const signedWeightPct = base <= 0 ? 999 : (100 * (a.weight - b.weight)) / base;

  const pairingWeightFactor = options?.pairingWeightFactor ?? 1;
  const pairingAgeFactor = options?.pairingAgeFactor ?? 1;
  const pairingExperienceFactor = options?.pairingExperienceFactor ?? 4;
  const pairingSkillFactor = options?.pairingSkillFactor ?? 15;
  const rankingScore = pairingWeightFactor * wPct + pairingAgeFactor * Math.abs(ageGapDays) / DAYS_PER_YEAR
    + pairingExperienceFactor * Math.abs(expGap) + pairingSkillFactor * Math.abs(skillGap);
  const signedDelta = pairingWeightFactor * signedWeightPct + pairingAgeFactor * ageGapDays / DAYS_PER_YEAR
    - pairingExperienceFactor * expGap - pairingSkillFactor * skillGap;
  const direction = Math.sign(signedDelta) || Math.sign(signedWeightPct)
    || Math.sign(ageGapDays) || Math.sign(-expGap) || Math.sign(-skillGap) || 1;
  const effectiveWeightPct = direction * rankingScore * DISPLAY_SCALE;
  return {
    score: effectiveWeightPct,
    rankingScore,
    details: {
      wDiff,
      wPct,
      ageGapDays,
      expGap,
      skillGap,
      allowancePct: signedDelta - signedWeightPct,
      effectiveWeightPct,
    } satisfies PairingScoreDetails,
  };
}
