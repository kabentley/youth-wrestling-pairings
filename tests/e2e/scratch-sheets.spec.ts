import { test, expect } from "@playwright/test";

import { resetDb, login, createTeam, testDb } from "./helpers";

test.beforeEach(resetDb);

test("check-in sheets exclude inactive and absent wrestlers without removing bout data", async ({ page }) => {
  await login(page);
  const home = await createTeam(page, "Tigers", "TIG");
  const away = await createTeam(page, "Bears", "BEAR");
  const db = testDb();
  try {
    const meet = await db.meet.create({ data: {
      name: "Scratch sheet regression", date: new Date("2026-12-19T00:00:00Z"),
      homeTeamId: home.id, status: "READY_FOR_CHECKIN", sendNotificationsToParents: false,
      meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] },
    } });
    const cases = [
      ["Active", true, "COMING", home.id],
      ["NoReply", true, null, home.id],
      ["Late", true, "LATE", away.id],
      ["Inactive", false, null, home.id],
      ["InactiveComing", false, "COMING", away.id],
      ["Absent", true, "ABSENT", home.id],
      ["NotComing", true, "NOT_COMING", away.id],
    ] as const;
    const wrestlers = [];
    for (const [first, active, status, teamId] of cases) {
      const wrestler = await db.wrestler.create({ data: {
        teamId, first, last: "Regression", active, weight: 60,
        birthdate: new Date("2017-01-01"), experienceYears: 1, skill: 3,
      } });
      wrestlers.push(wrestler);
      if (status) await db.meetWrestlerStatus.create({ data: { meetId: meet.id, wrestlerId: wrestler.id, status } });
    }
    const bout = await db.bout.create({ data: {
      meetId: meet.id, redId: wrestlers[0].id, greenId: wrestlers[3].id, pairingScore: 1, mat: 1, order: 1,
    } });
    const response = await page.request.get(`/api/wall-chart/${meet.id}`);
    expect(response.ok()).toBeTruthy();
    const chart = await response.json();
    expect(chart.wrestlers).toEqual(expect.arrayContaining([expect.objectContaining({ id: wrestlers[3].id, active: false })]));
    expect(chart.bouts).toEqual(expect.arrayContaining([expect.objectContaining({ id: bout.id, greenId: wrestlers[3].id })]));
    await page.goto(`/meets/${meet.id}`);
    await page.getByRole("button", { name: "Check-in Sheets", exact: true }).click();
    const names = page.locator(".scratch-sheet-root .name-value").filter({ hasText: /\S/ });
    await expect(names).toHaveText(["Regression, Active", "Regression, NoReply", "Regression, Late (LATE)"]);
  } finally {
    await db.$disconnect();
  }
});
