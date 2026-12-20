"use client";

import { useState } from "react";

import styles from "./CandidateFilters.module.css";

export type CandidateLimits = {
  age: number;
  weight: number;
  skill: number | null;
  experience: number | null;
};

const defaultChecks = {
  enforceAgeGap: true,
  enforceWeightCheck: true,
  enforceSkillGap: true,
  enforceExperienceGap: true,
  firstYearOnlyWithFirstYear: true,
  girlsWrestleGirls: true,
};
type Check = keyof typeof defaultChecks;

export function useCandidateFilters(defaults?: Partial<typeof defaultChecks>, defaultSameTeam = false) {
  const [overrides, setOverrides] = useState<Partial<typeof defaultChecks>>({});
  const [applyFilters, setApplyFilters] = useState(true);
  const [sameTeamOverride, setSameTeamOverride] = useState<boolean | null>(null);
  const checks = { ...defaultChecks, ...defaults, ...overrides };
  const includeSameTeam = sameTeamOverride ?? defaultSameTeam;
  const query = new URLSearchParams(Object.entries(checks).map(([key, checked]) => [key, String(checked && applyFilters)]));
  query.set("allowSameTeamMatches", String(includeSameTeam));
  return {
    checks, applyFilters, setApplyFilters, includeSameTeam, query: query.toString(),
    setCheck: (key: Check, checked: boolean) => setOverrides(current => ({ ...current, [key]: checked })),
    setIncludeSameTeam: setSameTeamOverride,
  };
}

export default function CandidateFilters({ filters, limits, layout = "pairings" }: {
  filters: ReturnType<typeof useCandidateFilters>;
  limits: CandidateLimits | null;
  layout?: "pairings" | "scratches";
}) {
  const skillLimit = limits?.skill ?? null;
  const experienceLimit = limits?.experience ?? null;
  const ageLabel = limits ? `Age ≤ ${limits.age} ${limits.age === 1 ? "year" : "years"}` : "Age limit";
  const weightLabel = limits ? `Weight ≤ ${limits.weight}%` : "Weight limit";

  function check(key: Check, label: string) {
    return <label style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
      <input type="checkbox" checked={filters.checks[key]} disabled={!filters.applyFilters}
        onChange={event => filters.setCheck(key, event.currentTarget.checked)} />{" "}
      {label}
    </label>;
  }

  return <div style={{ marginTop: layout === "pairings" ? 16 : 4 }}>
    <fieldset className={styles.box} aria-label="Candidate filters">
      <legend>
        <span className={styles.header}>
          <label className={styles.switchLabel}>
            <input className={styles.switchInput} type="checkbox" role="switch" aria-label="Apply candidate filters" checked={filters.applyFilters}
              onChange={event => filters.setApplyFilters(event.currentTarget.checked)} />
            <span className={styles.track} aria-hidden="true" />
          </label>
          <strong>Candidate filters</strong>
        </span>
      </legend>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px", opacity: filters.applyFilters ? 1 : 0.55 }}>
        {check("enforceAgeGap", ageLabel)}
        {check("enforceWeightCheck", weightLabel)}
        {skillLimit !== null && check("enforceSkillGap", `Skill ≤ ${skillLimit}`)}
        {experienceLimit !== null && check("enforceExperienceGap", `Experience ≤ ${experienceLimit} ${experienceLimit === 1 ? "year" : "years"}`)}
        {check("firstYearOnlyWithFirstYear", "First-year only rule")}
        {check("girlsWrestleGirls", "Girls wrestle girls")}
      </div>
    </fieldset>
    <label style={{ display: "inline-flex", gap: 5, alignItems: "center", marginTop: 8 }}>
      <input type="checkbox" checked={filters.includeSameTeam} onChange={event => filters.setIncludeSameTeam(event.currentTarget.checked)} />
      Include same team
    </label>
  </div>;
}
