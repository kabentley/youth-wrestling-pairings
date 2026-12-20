import { expect, test, type Page } from "@playwright/test";

import { login, resetDb, testDb } from "./helpers";

test.beforeEach(resetDb);
async function signIn(page: Page, username: string) {
  await page.goto("/auth/signin");
  await page.getByRole("textbox", { name: "Username (not email address)" }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill("admin1234");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect.poll(async () => (await (await page.request.get("/api/me")).json()).username).toBe(username);
}

test("only the head coordinator and admins manage deputies; deputies retain meet operations", async ({ page, browser }) => {
  test.setTimeout(180000);
  const db = testDb();
  const context = await browser.newContext();
  const assistantPage = await context.newPage();
  try {
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    const home = await db.team.create({ data: { name: "Home", symbol: "HOM" } });
    const away = await db.team.create({ data: { name: "Away", symbol: "AWY" } });
    const createCoach = (username: string, teamId: string) => db.user.create({ data: { username, firstName: username, role: "COACH", teamId, passwordHash: admin.passwordHash, emailVerified: new Date(), email: `${username}@example.invalid`, phone: "" } });
    const head = await createCoach("head", home.id);
    const assistant = await createCoach("assistant", home.id);
    const peer = await createCoach("peer", home.id);
    const visitor = await createCoach("visitor", away.id);
    await db.team.update({ where: { id: home.id }, data: { headCoachId: head.id } });
    const meet = await db.meet.create({ data: { name: "Coordinator access test", date: new Date("2026-12-20T00:00:00Z"), homeTeamId: home.id, status: "DRAFT", sendNotificationsToParents: false, meetTeams: { create: [{ teamId: home.id }, { teamId: away.id }] } } });
    const second = await db.meet.create({ data: { name: "Other meet", date: meet.date, homeTeamId: home.id, status: "READY_FOR_CHECKIN", meetTeams: { create: [{ teamId: home.id }] } } });
    const api = `/api/meets/${meet.id}`;
    await login(page);
    await signIn(assistantPage, "assistant");
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: true } })).status()).toBe(403);
    await signIn(page, "head");
    await page.goto(`/meets/${meet.id}`);
    await page.getByRole("button", { name: "Coordinator", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Coordinator access" });
    const coordinatorSection = dialog.getByRole("region", { name: "Deputy coordinator" });
    await expect(coordinatorSection).not.toContainText("visitor");
    await expect(dialog.locator('input[type="datetime-local"]')).toHaveCount(0);
    await expect(dialog.getByRole("checkbox")).toHaveCount(3);
    await dialog.getByRole("checkbox", { name: /visitor/ }).check();
    await dialog.getByRole("button", { name: "Grant coordinator access for assistant" }).click();
    await expect(dialog.getByRole("button", { name: "Revoke coordinator access for assistant" })).toBeVisible();
    // Granting coordinator access must preserve unsaved ordinary edit selections.
    await expect(dialog.getByRole("checkbox", { name: /visitor/ })).toBeChecked();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(await db.meetLockAccess.count({ where: { meetId: meet.id, userId: visitor.id } })).toBe(1);
    await page.getByRole("button", { name: "Coordinator", exact: true }).click();
    await expect(dialog.getByRole("checkbox", { name: /visitor/ })).toBeChecked();
    await dialog.getByRole("button", { name: "Everyone", exact: true }).click();
    for (const checkbox of await dialog.getByRole("checkbox").all()) await expect(checkbox).toBeChecked();
    await dialog.getByRole("button", { name: "Only me", exact: true }).click();
    for (const checkbox of await dialog.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
    await expect(dialog.getByRole("button", { name: "Revoke coordinator access for assistant" })).toBeVisible();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(await db.meetLockAccess.count({ where: { meetId: meet.id } })).toBe(0);
    expect(await db.meetCoordinatorAccess.count({ where: { meetId: meet.id, userId: assistant.id, revokedAt: null } })).toBe(1);
    await page.getByRole("button", { name: "Coordinator", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: visitor.id, granted: true } })).status()).toBe(400);
    expect((await assistantPage.request.post(`${api}/lock`)).ok()).toBe(true);
    expect((await assistantPage.request.post(`${api}/mats/assign`, { data: { numMats: 2 } })).ok()).toBe(true);
    expect((await assistantPage.request.post(`/api/meets/${second.id}/lock`)).status()).toBe(403);
    // Deputies cannot appoint another deputy, even on their own team.
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: true } })).status()).toBe(403);
    expect(await db.meetCoordinatorAccess.count({ where: { meetId: meet.id, userId: peer.id } })).toBe(0);
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: true } })).ok()).toBe(true);
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: false } })).status()).toBe(403);
    expect(await db.meetCoordinatorAccess.count({ where: { meetId: meet.id, userId: peer.id, revokedAt: null } })).toBe(1);
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: false } })).ok()).toBe(true);
    const deputyAccess = await (await assistantPage.request.get(`${api}/lock/access`)).json();
    expect(deputyAccess).toMatchObject({ isCoordinator: true, canManageLockAccess: true, canManageCoordinators: false });
    await assistantPage.goto(`/meets/${meet.id}`);
    await assistantPage.getByRole("button", { name: "Coordinator", exact: true }).click();
    const deputyDialog = assistantPage.getByRole("dialog", { name: "Coordinator access" });
    await expect(deputyDialog).toBeVisible();
    await expect(deputyDialog.getByRole("region", { name: "Deputy coordinator" })).toHaveCount(0);
    await expect(deputyDialog.getByRole("checkbox")).toHaveCount(3);
    // Ordinary edit-access controls remain available to deputies.
    await deputyDialog.getByRole("checkbox", { name: /visitor/ }).check();
    await deputyDialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(deputyDialog).not.toBeVisible();
    expect(await db.meetLockAccess.count({ where: { meetId: meet.id, userId: visitor.id } })).toBe(1);
    await assistantPage.goto("/");
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: visitor.id, granted: true } })).status()).toBe(403);
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: head.id, granted: false } })).status()).toBe(403);
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: assistant.id, granted: false } })).status()).toBe(403);
    expect((await assistantPage.request.delete(api)).status()).toBe(403);
    if (!await dialog.isVisible()) await page.getByRole("button", { name: "Coordinator", exact: true }).click();
    await dialog.getByRole("button", { name: "Revoke coordinator access for assistant" }).click();
    await expect(dialog.getByRole("button", { name: "Grant coordinator access for assistant" })).toBeVisible();
    expect((await db.meet.findUniqueOrThrow({ where: { id: meet.id } })).lockedById).toBeNull();
    expect((await assistantPage.request.post(`${api}/lock`)).status()).toBe(403);
    expect((await assistantPage.request.patch(`${api}/results`, { data: { completed: true } })).status()).toBe(403);
    expect((await assistantPage.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: true } })).status()).toBe(403);
    // An older ordinary grant survives coordinator revocation.
    await db.meetLockAccess.create({ data: { meetId: meet.id, userId: assistant.id } });
    expect((await assistantPage.request.post(`${api}/lock`)).ok()).toBe(true);
    expect((await assistantPage.request.patch(api, { data: { location: "Ordinary access" } })).ok()).toBe(true);
    expect((await assistantPage.request.patch(api, { data: { status: "ATTENDANCE" } })).status()).toBe(403);
    // A stored grant stops working if the coach moves even to another meet team.
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: assistant.id, granted: true } })).ok()).toBe(true);
    await db.user.update({ where: { id: assistant.id }, data: { teamId: away.id } });
    expect((await assistantPage.request.get(`${api}/attendees-email`)).status()).toBe(403);
    expect((await (await assistantPage.request.get(`${api}/lock/access`)).json()).isCoordinator).toBe(false);
    expect(await db.meetChange.count({ where: { meetId: meet.id, message: "Granted coordinator access for assistant.", actorId: head.id } })).toBe(2);
    expect((await db.team.findUniqueOrThrow({ where: { id: home.id } })).headCoachId).toBe(head.id);
    // Admins retain deputy-management authority without being the head coach.
    await signIn(page, "admin");
    expect((await (await page.request.get(`${api}/lock/access`)).json()).canManageCoordinators).toBe(true);
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: true } })).ok()).toBe(true);
    expect((await page.request.patch(`${api}/coordinators`, { data: { userId: peer.id, granted: false } })).ok()).toBe(true);
  } finally { await context.close(); await db.$disconnect(); }
});
