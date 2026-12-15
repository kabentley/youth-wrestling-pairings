import { test, expect } from "@playwright/test";

import { resetDb, login, createTeam, testDb } from "./helpers";

test.beforeEach(resetDb);

test("CSV import creates and re-import updates the same wrestler", async ({ page }) => {
  await login(page);
  const team = await createTeam(page);
  await page.goto("/rosters");
  await page.locator("select.team-picker").selectOption(team.id);
  for (const [weight, experience, skill] of [[52, 1, 3], [60, 2, 5]]) {
    await page.getByRole("button", { name: "Import or Update Roster" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "roster.csv", mimeType: "text/csv",
      buffer: Buffer.from(`first,last,weight,birthdate,experienceYears,skill\nJason,Nolf,${weight},2015-03-11,${experience},${skill}\n`),
    });
    await dialog.getByRole("button", { name: "Import / Update Roster" }).click();
    await expect(dialog).not.toBeVisible();
    const saved = page.locator(".roster-scroll tr");
    await expect(saved).toHaveCount(1);
    await expect(saved.getByPlaceholder("First", { exact: true })).toHaveValue("Jason");
    await expect(saved.getByPlaceholder("Weight", { exact: true })).toHaveValue(String(weight));
    await expect(saved.getByPlaceholder("Exp", { exact: true })).toHaveValue(String(experience));
    await expect(saved.getByPlaceholder("Skill", { exact: true })).toHaveValue(String(skill));
  }
  const db = testDb();
  try {
    expect(await db.wrestler.count()).toBe(1);
    expect(await db.wrestler.findFirst()).toMatchObject({ weight: 60, experienceYears: 2, skill: 5 });
  } finally { await db.$disconnect(); }
});
