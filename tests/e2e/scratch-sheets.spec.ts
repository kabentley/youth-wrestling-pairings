import { test, expect, type Page } from "@playwright/test";

import { resetDb, login, createTeam, testDb } from "./helpers";

test.beforeEach(resetDb);

async function signInCoach(page: Page, coach: { id: string; username: string }) {
  await page.goto("/auth/signin");
  await page.getByRole("textbox", { name: "Username (not email address)" }).fill(coach.username);
  await page.getByLabel("Password", { exact: true }).fill("admin1234");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect.poll(async () => (await (await page.request.get("/api/me")).json()).id).toBe(coach.id);
}

async function openScratchView(page: Page, meetId: string, view: "Check-in" | "Enter Scratches") {
  await page.goto(`/meets/${meetId}`);
  await page.getByRole("button", { name: "Scratches", exact: true }).click();
  await page.getByRole("button", { name: view, exact: true }).click();
}

async function createScratchWorkflowFixture(db: ReturnType<typeof testDb>) {
  const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
  const home = await db.team.create({ data: { name: "Tigers", symbol: "TIG" } });
  const away = await db.team.create({ data: { name: "Bears", symbol: "BEAR" } });
  const createCoach = (username: string) => db.user.create({ data: {
    username, role: "COACH", teamId: home.id, passwordHash: admin.passwordHash,
    email: `${username}@example.invalid`, phone: "",
  } });
  const coach = await createCoach("checkincoach");
  const otherCoach = await createCoach("othercheckincoach");
  const meet = await db.meet.create({ data: {
    name: "Check-in workflow", date: new Date("2026-12-19T00:00:00Z"),
    homeTeamId: home.id, status: "READY_FOR_CHECKIN", sendNotificationsToParents: false,
    meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] },
  } });
  const createWrestler = (first: string, last: string, teamId: string) => db.wrestler.create({ data: {
    first, last, teamId, weight: 60, birthdate: new Date("2017-01-01"), experienceYears: 1, skill: 3,
  } });
  const alex = await createWrestler("Alex", "Adams", home.id);
  const casey = await createWrestler("Casey", "Bennett", home.id);
  const morgan = await createWrestler("Morgan", "Diaz", home.id);
  const visitor = await createWrestler("Jordan", "Carter", away.id);
  await db.meetWrestlerStatus.createMany({ data: [
    { meetId: meet.id, wrestlerId: alex.id, status: "COMING" },
    { meetId: meet.id, wrestlerId: casey.id, status: "LATE" },
    { meetId: meet.id, wrestlerId: morgan.id, status: "NOT_COMING" },
    { meetId: meet.id, wrestlerId: visitor.id, status: "COMING" },
  ] });
  return { admin, home, away, coach, otherCoach, meet, alex, casey, morgan, visitor };
}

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

test("coaches can submit their own scratches but cannot generate replacement matches", async ({ page, browser }) => {
  const db = testDb();
  try {
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    const home = await db.team.create({ data: { name: "Tigers", symbol: "TIG" } });
    const away = await db.team.create({ data: { name: "Bears", symbol: "BEAR" } });
    const coach = await db.user.create({ data: {
      username: "checkincoach", role: "COACH", teamId: home.id, passwordHash: admin.passwordHash,
      email: "checkincoach@example.invalid", phone: "",
    } });
    const createMeet = (name: string) => db.meet.create({ data: {
      name, date: new Date("2026-12-19T00:00:00Z"), homeTeamId: home.id,
      status: "READY_FOR_CHECKIN", sendNotificationsToParents: false,
      meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] },
    } });
    const meet = await createMeet("First check-in");
    const secondMeet = await createMeet("Second check-in");
    const createWrestler = (first: string, last: string, teamId = home.id) => db.wrestler.create({ data: {
      teamId, first, last, weight: 60, birthdate: new Date("2017-01-01"), experienceYears: 1, skill: 3,
    } });
    const alex = await createWrestler("Alex", "Adams");
    const casey = await createWrestler("Casey", "Bennett");
    const visitor = await createWrestler("Jordan", "Carter", away.id);
    const wideRoster = await Promise.all(Array.from({ length: 11 }, (_, index) =>
      createWrestler(`Wrestler ${index + 1}`, "ZimmermanChristopherLongSurname"),
    ));
    await db.meetWrestlerStatus.createMany({ data: [
      { meetId: meet.id, wrestlerId: alex.id, status: "COMING" },
      { meetId: meet.id, wrestlerId: casey.id, status: "LATE" },
      { meetId: meet.id, wrestlerId: visitor.id, status: "COMING" },
      { meetId: secondMeet.id, wrestlerId: alex.id, status: "COMING" },
      ...wideRoster.map(wrestler => ({ meetId: secondMeet.id, wrestlerId: wrestler.id, status: "COMING" })),
    ] });
    const bout = await db.bout.create({ data: {
      meetId: meet.id, redId: casey.id, greenId: visitor.id, pairingScore: 1, mat: 1, order: 1,
    } });
    await db.meetCheckpoint.create({ data: {
      meetId: meet.id, name: "Check-in baseline", createdById: admin.id,
      teamSignature: [home.id, away.id].sort().join("|"),
      payload: {
        attendance: [alex.id, casey.id, visitor.id].map(wrestlerId => ({ wrestlerId, status: "COMING" })),
        bouts: [{ redId: casey.id, greenId: visitor.id, pairingScore: 1 }],
      },
    } });
    await signInCoach(page, coach);

    async function openCheckIn(meetId: string) {
      await openScratchView(page, meetId, "Check-in");
    }

    await openCheckIn(meet.id);
    await expect(page.getByRole("group", { name: "Scratches view" }).getByRole("button"))
      .toHaveText(["Check-in", "Enter Scratches"]);
    const roster = page.getByRole("list", { name: "Check-in roster" });
    const arrival = roster.getByRole("checkbox", { name: "Adams, Alex" });
    const countColumns = () => roster.evaluate(list => getComputedStyle(list).gridTemplateColumns.split(" ").length);
    expect(await countColumns()).toBe(5);
    await expect(roster.locator("label").first()).toHaveCSS("min-height", "28px");
    expect(await roster.evaluate(list => list.clientWidth === list.parentElement?.clientWidth)).toBe(true);
    await expect(roster.getByRole("checkbox")).toHaveCount(2);
    await expect(roster).not.toContainText("Carter");
    await arrival.check();
    await expect(page.getByRole("region", { name: "Team check-in" }).getByRole("status")).toHaveText("1 of 2 here");
    await openCheckIn(secondMeet.id);
    await expect(arrival).not.toBeChecked();
    await openCheckIn(meet.id);
    await expect(arrival).toBeChecked();
    expect(await db.meetWrestlerStatus.findFirstOrThrow({ where: { meetId: meet.id, wrestlerId: alex.id } }))
      .toMatchObject({ status: "COMING" });

    const scratchUrl = `/api/meets/${meet.id}/scratches`;
    expect((await page.request.patch(scratchUrl, { data: { completeTeamId: away.id } })).status()).toBe(403);
    expect((await page.request.patch(scratchUrl, { data: { changes: [
      { wrestlerId: casey.id, absent: true }, { wrestlerId: visitor.id, absent: true },
    ], completeTeamId: home.id } })).status()).toBe(403);
    expect(await db.bout.count({ where: { id: bout.id } })).toBe(1);
    await page.getByRole("button", { name: "Enter Scratches", exact: true }).click();
    await expect(page.getByRole("button", { name: "TIG", exact: true })).toHaveCount(0);
    await expect(page.getByText("Enter scratches for:", { exact: true })).toBeVisible();
    const possible = page.getByRole("region", { name: "Possible Scratches" });
    await expect(possible).toContainText("Casey Bennett");
    await expect(possible).not.toContainText("Alex Adams");
    await page.getByRole("checkbox", { name: "Show checked-in wrestlers" }).check();
    await expect(possible).toContainText("Alex Adams");
    const checkedRow = possible.getByRole("row").filter({ hasText: "Alex Adams" });
    await expect(checkedRow).toContainText("Checked in");
    await expect(checkedRow).toHaveCSS("background-color", "rgb(238, 240, 242)");
    const awaitingRow = possible.getByRole("row").filter({ hasText: "Casey Bennett" });
    await expect(awaitingRow).toHaveCSS("background-color", "rgb(230, 247, 230)");
    await awaitingRow.click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByText("Team check-in complete", { exact: true })).toBeVisible();
    await expect(possible).toBeVisible();
    expect(await db.meetWrestlerStatus.findFirstOrThrow({ where: { meetId: meet.id, wrestlerId: casey.id } }))
      .toMatchObject({ status: "ABSENT" });
    expect(await db.meetWrestlerStatus.findFirstOrThrow({ where: { meetId: meet.id, wrestlerId: visitor.id } }))
      .toMatchObject({ status: "COMING" });
    expect(await db.meetTeam.findUniqueOrThrow({ where: { meetId_teamId: { meetId: meet.id, teamId: home.id } } }))
      .toMatchObject({ checkinCompletedById: coach.id });
    expect(await db.bout.count({ where: { id: bout.id } })).toBe(0);
    expect(await db.meetLockAccess.count({ where: { meetId: meet.id, userId: coach.id } })).toBe(0);
    const generateUrl = `${scratchUrl}/auto-pairings`;
    const coachGenerate = await page.request.post(generateUrl);
    expect(coachGenerate.status()).toBe(403);
    expect((await page.request.post(`/api/meets/${meet.id}/pairings/add`, {
      data: { redId: alex.id, greenId: visitor.id },
    })).status()).toBe(403);
    expect(await db.bout.count({ where: { meetId: meet.id } })).toBe(0);

    const adminPage = await browser.newPage();
    try {
      await login(adminPage);
      await adminPage.goto(`/meets/${meet.id}`);
      await adminPage.getByRole("button", { name: "Scratches", exact: true }).click();
      await expect(adminPage.getByRole("button", { name: /^TIG/ })).toBeVisible();
      await expect(adminPage.getByRole("button", { name: "BEAR", exact: true })).toBeVisible();
      await expect(adminPage.getByRole("region", { name: "Possible Scratches" })).toHaveCount(0);
      const adminGenerate = await adminPage.request.post(generateUrl);
      expect(adminGenerate.ok(), await adminGenerate.text()).toBe(true);
      expect(await adminGenerate.json()).toMatchObject({ created: 1 });
      expect(await db.bout.findFirst({ where: { meetId: meet.id } }))
        .toMatchObject({ redId: alex.id, greenId: visitor.id });
    } finally {
      await adminPage.close();
    }

    await page.getByRole("button", { name: "Check-in", exact: true }).click();
    await arrival.uncheck();
    await openCheckIn(meet.id);
    await expect(arrival).not.toBeChecked();
    await openCheckIn(secondMeet.id);
    await expect(roster.getByRole("checkbox")).toHaveCount(12);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect.poll(countColumns).toBe(6);
    await page.setViewportSize({ width: 830, height: 844 });
    await expect.poll(countColumns).toBe(3);
    expect(await roster.locator("li").last().evaluate(row => {
      const label = row.querySelector("label span");
      return row.getBoundingClientRect().right <= document.documentElement.clientWidth
        && Boolean(label && label.scrollWidth <= label.clientWidth);
    })).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(countColumns).toBe(1);
    await page.getByRole("button", { name: "Enter Scratches", exact: true }).click();
    await expect(possible).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const rosterBounds = await possible.boundingBox();
    expect(rosterBounds!.width).toBeGreaterThan(330);
    expect(rosterBounds!.x + rosterBounds!.width).toBeLessThanOrEqual(390);
    await page.getByRole("textbox", { name: "Scratch roster search" })
      .evaluate(input => input.scrollIntoView({ block: "start" }));
    await expect(page.getByRole("button", { name: "Done", exact: true })).toBeInViewport();
    await db.meet.update({ where: { id: meet.id }, data: { status: "DRAFT" } });
    expect((await page.request.patch(scratchUrl, { data: { completeTeamId: home.id } })).status()).toBe(400);
  } finally {
    await db.$disconnect();
  }
});

test("checkmarks follow the coach across tabs in the same browser", async ({ page, browser }) => {
  const db = testDb();
  const secondTab = await page.context().newPage();
  const differentBrowser = await browser.newPage();
  try {
    const { coach, otherCoach, meet, alex } = await createScratchWorkflowFixture(db);
    await signInCoach(page, coach);
    await openScratchView(page, meet.id, "Check-in");
    await openScratchView(secondTab, meet.id, "Check-in");

    const search = page.getByRole("searchbox", { name: "Search check-in wrestlers" });
    const alexAtCheckIn = (tab: Page) => tab.getByRole("checkbox", { name: "Adams, Alex" });
    const roster = page.getByRole("list", { name: "Check-in roster" });
    await expect(roster.getByRole("checkbox")).toHaveCount(2);
    await search.fill("ALEX, adams");
    await expect(roster.getByRole("checkbox")).toHaveCount(1);
    await alexAtCheckIn(page).check();
    await expect(page.getByRole("region", { name: "Team check-in" }).getByRole("status")).toHaveText("1 of 2 here");
    await expect(alexAtCheckIn(secondTab)).toBeChecked();
    await search.fill("no matching wrestler");
    await expect(page.getByText("No wrestlers match this search.", { exact: true })).toBeVisible();
    await search.clear();
    await expect(alexAtCheckIn(page)).toBeChecked();

    await signInCoach(differentBrowser, coach);
    await openScratchView(differentBrowser, meet.id, "Check-in");
    await expect(alexAtCheckIn(differentBrowser)).not.toBeChecked();
    await signInCoach(page, otherCoach);
    await openScratchView(page, meet.id, "Check-in");
    await expect(alexAtCheckIn(page)).not.toBeChecked();
    await signInCoach(page, coach);
    await openScratchView(page, meet.id, "Check-in");
    await expect(alexAtCheckIn(page)).toBeChecked();
    expect(await db.meetWrestlerStatus.findUniqueOrThrow({ where: { meetId_wrestlerId: { meetId: meet.id, wrestlerId: alex.id } } }))
      .toMatchObject({ status: "COMING", lastChangedById: null });
  } finally {
    await secondTab.close();
    await differentBrowser.close();
    await db.$disconnect();
  }
});

test("coaches can cancel scratch edits, then save and restore wrestlers", async ({ page }) => {
  const db = testDb();
  try {
    const { admin, home, away, coach, meet, alex, morgan, visitor } = await createScratchWorkflowFixture(db);
    const bout = { redId: alex.id, greenId: visitor.id, pairingScore: 1, mat: 1, order: 1 };
    await db.bout.create({ data: { meetId: meet.id, ...bout } });
    await db.meetCheckpoint.create({ data: {
      meetId: meet.id, name: "Check-in baseline", createdById: admin.id,
      teamSignature: [home.id, away.id].sort().join("|"), payload: { bouts: [bout] },
    } });
    const statusOf = async (wrestlerId: string) => (await db.meetWrestlerStatus.findUniqueOrThrow({
      where: { meetId_wrestlerId: { meetId: meet.id, wrestlerId } },
    })).status;
    const currentBouts = () => db.bout.findMany({ where: { meetId: meet.id } });

    await signInCoach(page, coach);
    await openScratchView(page, meet.id, "Enter Scratches");
    const possible = page.getByRole("region", { name: "Possible Scratches" });
    const alexRow = possible.getByRole("row").filter({ hasText: "Alex Adams" });
    async function queueScratchAndArrival() {
      await alexRow.click();
      await expect(alexRow).toContainText("scratched");
      await page.getByRole("button", { name: "Unexpected arrivals", exact: true }).click();
      await page.getByRole("row").filter({ hasText: "Morgan Diaz" }).getByRole("button", { name: "Add to meet" }).click();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(possible).toContainText("Morgan Diaz");
    }

    await queueScratchAndArrival();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("region", { name: "Team check-in" })).toBeVisible();
    expect(await statusOf(alex.id)).toBe("COMING");
    expect(await statusOf(morgan.id)).toBe("NOT_COMING");
    expect(await currentBouts()).toMatchObject([bout]);

    await page.getByRole("button", { name: "Enter Scratches", exact: true }).click();
    await expect(alexRow).not.toContainText("scratched");
    await expect(possible).not.toContainText("Morgan Diaz");
    await queueScratchAndArrival();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByText("Team check-in complete", { exact: true })).toBeVisible();
    expect(await statusOf(alex.id)).toBe("ABSENT");
    expect(await statusOf(morgan.id)).toBe("COMING");
    expect(await currentBouts()).toHaveLength(0);

    await page.getByRole("button", { name: "Check-in", exact: true }).click();
    const roster = page.getByRole("list", { name: "Check-in roster" });
    await expect(roster.getByRole("checkbox", { name: "Diaz, Morgan" })).toBeVisible();
    await expect(roster.getByRole("checkbox", { name: "Adams, Alex" })).toHaveCount(0);
    await page.getByRole("button", { name: "Enter Scratches", exact: true }).click();
    await expect(alexRow).toContainText("scratched");
    await alexRow.click();
    const restored = page.waitForResponse(response => response.request().method() === "PATCH"
      && response.url().endsWith(`/api/meets/${meet.id}/scratches`));
    await page.getByRole("button", { name: "Done", exact: true }).click();
    expect((await restored).ok()).toBe(true);
    await expect(page.getByRole("status")).toContainText("re-added 1 checkpoint bout");
    expect(await statusOf(alex.id)).toBe("COMING");
    expect(await currentBouts()).toMatchObject([bout]);
  } finally {
    await db.$disconnect();
  }
});
