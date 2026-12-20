import { expect, test } from "@playwright/test";

import { login, resetDb } from "./helpers";

test.beforeEach(resetDb);

test("No limit is one step below zero and saves automatically", async ({ page }) => {
  await login(page);
  await page.goto("/admin?tab=pairings");
  const skill = page.getByLabel("Maximum skill difference", { exact: true });
  const experience = page.getByLabel("Maximum experience difference (years)", { exact: true });
  await expect(skill).toBeEnabled();
  await expect(skill).toHaveAttribute("aria-valuetext", "No limit");
  await expect(page.getByRole("checkbox", { name: /No limit/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save difference limits" })).toHaveCount(0);
  for (const input of [skill, experience]) {
    await input.focus();
    await input.press("ArrowUp");
    await expect(input).toHaveValue("0");
    await input.fill("");
    await expect(input).toHaveValue("");
    await input.fill("2");
    await input.press("ArrowUp");
    await expect(input).toHaveValue("3");
    await input.press("ArrowDown");
    await expect(input).toHaveValue("2");
    await input.fill("0");
    await input.blur();
  }
  await expect.poll(async () => (await (await page.request.get("/api/league")).json())).toMatchObject({ maxSkillGap: 0, maxExperienceGapYears: 0 });
  await page.reload();
  for (const input of [skill, experience]) {
    await expect(input).toHaveValue("0");
    await input.focus();
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-valuetext", "No limit");
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-valuetext", "No limit");
    await input.blur();
  }
  await expect.poll(async () => (await (await page.request.get("/api/league")).json())).toMatchObject({ maxSkillGap: null, maxExperienceGapYears: null });
  await page.reload();
  await expect(skill).toHaveAttribute("aria-valuetext", "No limit");
  await expect(experience).toHaveAttribute("aria-valuetext", "No limit");
  expect((await page.request.put("/api/league", { data: { maxSkillGap: -1 } })).status()).toBe(400);
});
