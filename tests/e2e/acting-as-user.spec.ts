import { expect, test } from "@playwright/test";

import { createTeam, login, resetDb, testDb } from "./helpers";

test("admins can use the app as a coach and return to their own account", async ({ page }) => {
  await resetDb();
  await login(page);
  const team = await createTeam(page);
  const db = testDb();
  try {
    const coach = await db.user.create({ data: {
      username: "testcoach", email: "coach@example.com", phone: "", role: "COACH", teamId: team.id,
    } });

    await page.goto("/admin?tab=users");
    await page.getByRole("button", { name: "Use app as testcoach" }).click();
    await expect(page.getByRole("complementary", { name: "User switch" })).toContainText("Using the app as testcoach");
    expect(await (await page.request.get("/api/me")).json()).toMatchObject({ id: coach.id, role: "COACH", teamId: team.id });
    expect((await page.request.get("/api/admin/users")).ok()).toBe(false);
    expect((await page.request.patch("/api/account", { data: {} })).status()).toBe(403);

    const { csrfToken } = await (await page.request.get("/api/auth/csrf")).json();
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    await page.request.post("/api/auth/session", {
      data: { csrfToken, data: { action: "start-acting-as", userId: admin.id } },
    });
    expect(await (await page.request.get("/api/me")).json()).toMatchObject({ id: coach.id, role: "COACH" });

    await db.user.update({ where: { id: coach.id }, data: { sessionVersion: { increment: 1 } } });
    await page.reload();
    await expect(page.getByRole("complementary", { name: "User switch" })).toContainText("This user session has ended.");
    await page.getByRole("button", { name: "Return to admin" }).click();
    await expect(page).toHaveURL(/\/admin\?tab=users$/);
    expect(await (await page.request.get("/api/me")).json()).toMatchObject({ id: admin.id, role: "ADMIN" });
  } finally {
    await db.$disconnect();
  }
});
