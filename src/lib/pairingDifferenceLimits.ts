type WrestlerLevels = { skill: number; experienceYears: number };
type DifferenceLimits = { maxSkillGap?: number | null; maxExperienceGapYears?: number | null };

export function withinPairingDifferenceLimits(a: WrestlerLevels, b: WrestlerLevels, limits?: DifferenceLimits | null) {
  return (limits?.maxSkillGap == null || Math.abs(a.skill - b.skill) <= limits.maxSkillGap)
    && (limits?.maxExperienceGapYears == null || Math.abs(a.experienceYears - b.experienceYears) <= limits.maxExperienceGapYears);
}
