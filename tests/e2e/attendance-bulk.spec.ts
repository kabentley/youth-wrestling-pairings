import { expect, test } from "@playwright/test";

import { login, resetDb, testDb } from "./helpers";

test.beforeEach(resetDb);
test("All Not Coming updates only visible no-reply wrestlers on the selected team", async ({ page }) => {
  const db = testDb();
  try {
    const home = await db.team.create({ data: { name: "Home", symbol: "HOM" } });
    const away = await db.team.create({ data: { name: "Away", symbol: "AWY" } });
    await db.user.update({ where: { username: "admin" }, data: { teamId: home.id } });
    const meet = await db.meet.create({ data: { name: "Attendance test", date: new Date("2026-12-20"), status: "ATTENDANCE", homeTeamId: home.id, meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] } } });
    const wrestlers: { id: string }[] = [];
    for (const [last, teamId] of [["Selected", home.id], ["Hidden", home.id], ["Responded", home.id], ["Away", away.id]]) {
      wrestlers.push(await db.wrestler.create({ data: { first: "Demo", last, teamId, birthdate: new Date("2017-01-01"), weight: 60, experienceYears: 2, skill: 2, active: true } }));
    }
    await db.meetWrestlerStatus.create({ data: { meetId: meet.id, wrestlerId: wrestlers[2].id, status: "COMING" } });
    await login(page);
    await page.goto(`/meets/${meet.id}`);
    await page.getByRole("button", { name: "Attendance", exact: true }).click();
    await expect(page.getByRole("button", { name: "All Coming", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "All Not Coming", exact: true })).toBeDisabled();
    await db.meet.update({ where: { id: meet.id }, data: { status: "DRAFT" } });
    await page.request.post(`/api/meets/${meet.id}/lock`, { data: { action: "acquire" } });
    await page.reload();
    await page.getByRole("button", { name: "Attendance", exact: true }).click();
    await expect(page.getByRole("button", { name: "All Coming", exact: true })).toBeEnabled();
    await page.getByRole("textbox", { name: "No Reply search", exact: true }).fill("Selected");
    await expect(page.getByRole("button", { name: "All Not Coming", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "All Not Coming", exact: true }).click();
    await expect.poll(async () => (await db.meetWrestlerStatus.findUnique({ where: { meetId_wrestlerId: { meetId: meet.id, wrestlerId: wrestlers[0].id } } }))?.status).toBe("NOT_COMING");
    expect(await db.meetWrestlerStatus.count({ where: { meetId: meet.id, wrestlerId: { in: [wrestlers[1].id, wrestlers[3].id] } } })).toBe(0);
    expect((await db.meetWrestlerStatus.findUniqueOrThrow({ where: { meetId_wrestlerId: { meetId: meet.id, wrestlerId: wrestlers[2].id } } })).status).toBe("COMING");
  } finally { await db.$disconnect(); }
});
