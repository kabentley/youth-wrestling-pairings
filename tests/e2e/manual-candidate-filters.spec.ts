import { expect, test } from "@playwright/test";

import { login, resetDb, testDb } from "./helpers";

test.beforeEach(resetDb);

test("manual pairing filters can be bypassed and restored without including teammates", async ({ page }) => {
  const db = testDb();
  try {
    await db.league.updateMany({ data: { maxSkillGap: 1, maxExperienceGapYears: 1 } });
    const home = await db.team.create({ data: { name: "Home", symbol: "HOM" } });
    const away = await db.team.create({ data: { name: "Away", symbol: "AWY" } });
    const meet = await db.meet.create({
      data: {
        name: "Manual filters test", date: new Date("2026-12-20"), homeTeamId: home.id,
        status: "DRAFT", meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] },
      },
    });
    const createWrestler = async (last: string, teamId: string, skill: number, experienceYears: number, status = "COMING") => {
      const wrestler = await db.wrestler.create({
        data: { first: "Demo", last, teamId, skill, experienceYears, birthdate: new Date("2017-01-01"), weight: 60 },
      });
      await db.meetWrestlerStatus.create({ data: { meetId: meet.id, wrestlerId: wrestler.id, status } });
      return wrestler;
    };
    const target = await createWrestler("Target", home.id, 1, 1);
    await createWrestler("Teammate", home.id, 1, 1);
    await createWrestler("SkillGap", away.id, 3, 1);
    await createWrestler("ExperienceGap", away.id, 1, 3);
    const scratched = await createWrestler("Scratched", away.id, 1, 1, "ABSENT");
    await db.meetCheckpoint.create({
      data: {
        meetId: meet.id, name: "Check-in test checkpoint", teamSignature: "",
        createdById: (await db.user.findUniqueOrThrow({ where: { username: "admin" } })).id,
        payload: { bouts: [{ redId: target.id, greenId: scratched.id }] },
      },
    });

    await login(page);
    await page.goto(`/meets/${meet.id}`);
    await page.getByRole("button", { name: "Pairings", exact: true }).click();
    await page.getByText("Target", { exact: true }).click();
    const skill = page.getByRole("checkbox", { name: "Skill ≤ 1", exact: true });
    const experience = page.getByRole("checkbox", { name: "Experience ≤ 1 year", exact: true });
    const teammates = page.getByRole("checkbox", { name: "Include same team" });
    const candidates = page.getByRole("region", { name: "Possible additional matches" });
    const candidate = (name: string) => candidates.getByRole("row").filter({ hasText: name });
    await expect(skill).toBeChecked();
    await expect(experience).toBeChecked();
    await skill.uncheck();
    await expect(candidate("SkillGap")).toBeVisible();
    await expect(candidate("ExperienceGap")).toHaveCount(0);
    const applyFilters = page.getByRole("switch", { name: "Apply candidate filters", exact: true });
    await applyFilters.click();
    await expect(applyFilters).not.toBeChecked();
    await expect(candidate("ExperienceGap")).toBeVisible();
    await expect(experience).toBeDisabled();
    await expect(experience).toBeChecked();
    await expect(skill).not.toBeChecked();
    await expect(teammates).not.toBeChecked();
    await expect(teammates).toBeEnabled();
    await page.getByRole("cell", { name: "Teammate", exact: true }).click();
    await expect(applyFilters).not.toBeChecked();
    await expect(experience).toBeDisabled();
    await expect(skill).not.toBeChecked();
    await expect(candidate("ExperienceGap")).toBeVisible();
    await applyFilters.click();
    await expect(applyFilters).toBeChecked();
    await expect(skill).not.toBeChecked();
    await expect(experience).toBeChecked();
    await expect(candidate("ExperienceGap")).toHaveCount(0);

    await db.meet.update({ where: { id: meet.id }, data: { status: "READY_FOR_CHECKIN" } });
    await page.reload();
    await page.getByRole("button", { name: "Scratches", exact: true }).click();
    await page.getByRole("cell", { name: "Demo Target (HOM)", exact: true }).first().click();
    await expect(skill).toBeChecked();
    await applyFilters.click();
    await expect(candidate("SkillGap")).toBeVisible();
    await expect(candidate("ExperienceGap")).toBeVisible();
    await expect(candidate("Teammate")).toHaveCount(0);
    await teammates.check();
    await expect(candidate("Teammate")).toBeVisible();
    await page.getByRole("cell", { name: "Demo Teammate (HOM)", exact: true }).first().click();
    await expect(applyFilters).not.toBeChecked();
    await expect(skill).toBeChecked();
    await expect(skill).toBeDisabled();
    await expect(teammates).toBeChecked();
    await expect(candidate("Target")).toBeVisible();
    await applyFilters.click();
    await expect(candidate("SkillGap")).toHaveCount(0);
    await expect(candidate("Target")).toBeVisible();

    await db.league.updateMany({ data: { maxSkillGap: null, maxExperienceGapYears: null } });
    await page.reload();
    await page.getByRole("button", { name: "Scratches", exact: true }).click();
    await page.getByRole("cell", { name: "Demo Target (HOM)", exact: true }).first().click();
    await expect(candidate("SkillGap")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Age ≤ 1 year", exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Weight ≤ 10%", exact: true })).toBeChecked();
    await expect(skill).toHaveCount(0);
    await expect(experience).toHaveCount(0);
    await expect(page.getByText("No limit")).toHaveCount(0);
    await expect(applyFilters).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
