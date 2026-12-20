import { expect, test } from "@playwright/test";

import { login, resetDb } from "./helpers";

test.beforeEach(resetDb);
test("scoring weights allow blank editing, decimals, stepping, zero and persistence", async ({ page }) => {
  await login(page);
  await page.goto("/admin?tab=pairings");
  const weight = page.getByLabel("Weight difference multiplier", { exact: true });
  const skill = page.getByLabel("Skill difference multiplier", { exact: true });
  await expect(weight).toHaveValue("1");
  await expect(skill).toHaveValue("15");
  const fairness = page.locator(".admin-card").filter({ has: page.getByRole("heading", { name: "Pairings fairness", exact: true }) });
  await expect(fairness.getByLabel("Weight difference multiplier", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Age Bias (% per year)", { exact: true })).toHaveCount(0);
  const automatic = page.locator(".admin-card").filter({ has: page.getByRole("heading", { name: "Automatic pairings", exact: true }) });
  await expect(automatic.getByLabel("Weight difference multiplier", { exact: true })).toHaveCount(0);
  await weight.fill("");
  await expect(weight).toHaveValue("");
  expect((await (await page.request.get("/api/league")).json()).pairingWeightFactor).toBe(1);
  await weight.fill("2.5");
  await weight.press("ArrowUp");
  await expect(weight).toHaveValue("2.6");
  await weight.press("ArrowDown");
  await expect(weight).toHaveValue("2.5");
  await weight.blur();
  await skill.fill("0");
  await skill.blur();
  await expect.poll(async () => (await (await page.request.get("/api/league")).json())).toMatchObject({ pairingWeightFactor: 2.5, pairingSkillFactor: 0 });
  await skill.fill("");
  await expect(skill).toHaveValue("");
  await skill.blur();
  await expect(skill).toHaveValue("0");
  await page.reload();
  await expect(weight).toHaveValue("2.5");
  await expect(skill).toHaveValue("0");
  expect((await page.request.put("/api/league", { data: { pairingWeightFactor: -1 } })).status()).toBe(400);
});
