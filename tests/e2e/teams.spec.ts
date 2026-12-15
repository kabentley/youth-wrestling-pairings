import { test, expect } from "@playwright/test";

import { resetDb, login, testDb } from "./helpers";

test.beforeEach(resetDb);

test("create a team and add a wrestler", async ({ page }) => {
  await login(page);
  await page.goto("/admin?tab=teams");
  await page.getByRole("button", { name: "Add New Team" }).click();
  const dialog = page.getByRole("dialog", { name: "Add New Team" });
  await dialog.getByPlaceholder("Team name").fill("Tigers");
  await dialog.getByPlaceholder("Symbol (2-4)").fill("TIG");
  await dialog.getByRole("button", { name: "Add Team", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Tigers" })).toBeVisible();
  await page.goto("/rosters");
  await page.locator("select.team-picker").selectOption({ label: "TIG - Tigers" });
  await expect(page.getByText("No wrestlers yet.", { exact: true })).toBeVisible();
  const row = page.locator("tr.new-row").first();
  await row.getByPlaceholder("First", { exact: true }).fill("Jason");
  await row.getByPlaceholder("Last", { exact: true }).fill("Nolf");
  await row.getByPlaceholder("Weight", { exact: true }).fill("52");
  await row.locator('input[type="date"]').fill("2015-03-11");
  await row.getByPlaceholder("Exp", { exact: true }).fill("1");
  await row.getByPlaceholder("Skill", { exact: true }).fill("3");
  await expect(row.getByPlaceholder("First", { exact: true })).toHaveValue("Jason");
  await row.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save Changes", exact: true })).not.toBeVisible();
  await page.reload();
  const saved = page.locator(".roster-scroll tr");
  await expect(saved.getByPlaceholder("First", { exact: true })).toHaveValue("Jason");
  await expect(saved.getByPlaceholder("Weight", { exact: true })).toHaveValue("52");
  const db = testDb();
  try {
    expect(await db.wrestler.count()).toBe(1);
    expect(await db.wrestler.findFirst()).toMatchObject({ first: "Jason", last: "Nolf", weight: 52, experienceYears: 1, skill: 3 });
  } finally { await db.$disconnect(); }
});
