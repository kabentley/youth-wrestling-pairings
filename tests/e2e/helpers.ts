import path from "node:path";

import { expect, type Page } from "@playwright/test";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";


export function testDb() {
  const url = `file:${path.resolve("prisma/e2e.db").replace(/\\/g, "/")}`;
  if (process.env.DATABASE_URL !== url) throw new Error("E2E database URL must point to this checkout's prisma/e2e.db");
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
}

export async function resetDb() {
  const db = testDb();
  try {
    // Delete child tables first due to FKs
    await db.feedbackThread.deleteMany();
    await db.bout.deleteMany();
    await db.meetTeam.deleteMany();
    await db.meet.deleteMany();
    await db.team.updateMany({ data: { headCoachId: null } });
    await db.user.deleteMany();
    await db.wrestler.deleteMany();
    await db.team.deleteMany();
    await db.session.deleteMany();
    await db.account.deleteMany();
    await db.user.deleteMany();
    await db.league.deleteMany();
    await db.league.create({ data: { name: "Test League", emailDeliveryMode: "off" } });

    // Create test user
    const username = "admin";
    const passwordHash = await bcrypt.hash("admin1234", 10);
    await db.user.create({
      data: {
        username,
        name: "Admin",
        role: "ADMIN",
        emailVerified: new Date(),
        passwordHash,
        email: `${username}@example.com`,
        phone: "",
      },
    });
  } finally {
    await db.$disconnect();
  }
}

export async function login(page: Page) {
  await page.goto("/auth/signin");
  await page.getByRole("textbox", { name: "Username (not email address)" }).fill("admin");
  await page.getByLabel("Password", { exact: true }).fill("admin1234");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth\/signin/);
  await expect.poll(async () => (await (await page.request.get("/api/auth/session")).json()).user?.role).toBe("ADMIN");
}

export async function createTeam(page: Page, name = "Tigers", symbol = "TIG") {
  const response = await page.request.post("/api/teams", { data: { name, symbol } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json() as Promise<{ id: string; name: string; symbol: string }>;
}
