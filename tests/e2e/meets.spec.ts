import { test, expect, type APIResponse, type Response } from "@playwright/test";

import { resetDb, login, createTeam, testDb } from "./helpers";

test.beforeEach(resetDb);

async function checked(response: APIResponse | Response) {
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

test("create meet, generate pairings, assign mats, save a result and lock a bout", async ({ page }) => {
  await login(page);
  const home = await createTeam(page, "Tigers", "TIG");
  const away = await createTeam(page, "Bears", "BEAR");
  const db = testDb();
  try {
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    await db.user.update({ where: { id: admin.id }, data: { teamId: home.id } });
    await db.team.update({ where: { id: home.id }, data: { headCoachId: admin.id } });
    for (const [teamId, first, weight] of [[home.id, "Ben", 52], [home.id, "Sam", 75], [away.id, "Max", 53], [away.id, "Leo", 76]] as const) {
      await db.wrestler.create({ data: { teamId, first, last: "Test", weight, birthdate: new Date("2017-01-01"), experienceYears: 1, skill: 3 } });
    }
    const meet = await checked(await page.request.post("/api/meets", { data: {
      date: "2026-12-12", teamIds: [home.id, away.id], homeTeamId: home.id,
      numMats: 2, matchesPerWrestler: 1, maxMatchesPerWrestler: 1, sendNotificationsToParents: false,
    } }));
    // Record attendance through the same API used by the attendance screen.
    for (const wrestler of await db.wrestler.findMany()) {
      await checked(await page.request.patch(`/api/meets/${meet.id}/wrestlers/status`, { data: { wrestlerId: wrestler.id, status: "COMING" } }));
    }
    await checked(await page.request.patch(`/api/meets/${meet.id}`, { data: { status: "DRAFT" } }));
    await checked(await page.request.post(`/api/meets/${meet.id}/lock`));
    await page.goto(`/meets/${meet.id}?edit=1`);
    await page.getByRole("button", { name: "Pairings", exact: true }).click();
    await page.getByRole("button", { name: "Run Auto Pairings", exact: true }).click();
    const modal = page.locator(".modal-card").filter({ has: page.getByRole("heading", { name: "Run Auto Pairings", exact: true }) });
    const generated = page.waitForResponse(r => r.url().includes("/pairings/generate") && r.request().method() === "POST");
    await modal.getByRole("button", { name: "Run Auto Pairings", exact: true }).click();
    await checked(await generated);
    await expect(modal).not.toBeVisible();
    await checked(await page.request.post(`/api/meets/${meet.id}/mats/assign`, { data: { numMats: 2 } }));
    const bouts = await db.bout.findMany({ where: { meetId: meet.id }, orderBy: [{ mat: "asc" }, { order: "asc" }] });
    expect(bouts).toHaveLength(2);
    for (const bout of bouts) {
      expect(bout.mat).toBeGreaterThan(0);
      expect(bout.order).toBeGreaterThan(0);
    }
    const first = bouts[0];
    const mats: Record<string, string[]> = {};
    for (const bout of bouts) (mats[String(bout.mat)] ??= []).push(bout.id);
    await checked(await page.request.post(`/api/meets/${meet.id}/bouts/reorder`, { data: { mats, lockedBoutIds: [first.id] } }));
    expect((await db.bout.findUniqueOrThrow({ where: { id: first.id } })).locked).toBe(true);
    await checked(await page.request.patch(`/api/bouts/${first.id}/result`, { data: { winnerId: first.redId, type: "DEC", score: "6-2" } }));
    expect(await db.bout.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ resultWinnerId: first.redId, resultScore: "6-2", resultType: "DEC" });
    await page.goto(`/results/${meet.id}`);
    await expect(page.getByRole("heading", { name: /Results/i }).first()).toBeVisible();
    const resultRow = page.getByRole("row").filter({ has: page.locator(`option[value="${first.redId}"]`) });
    await expect(resultRow.locator("select.first-field")).toHaveValue(first.redId);
  } finally { await db.$disconnect(); }
});
