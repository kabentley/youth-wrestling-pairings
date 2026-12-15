import { test, expect } from "@playwright/test";

import { resetDb, login, createTeam, testDb } from "./helpers";

test.beforeEach(resetDb);

const cases = [
  { name: "handles mixed phone formats", phones: ["(555) 123-4567", "555-123-4568", "5551234569", "1-555-123-4570", "15551234571", "", "555-1234", "555123456789", "555-1234 ext 123", "(invalid)"], valid: 6 },
  { name: "validates blank and formatted phones", phones: ["5551112222", "", "555-111-2223", "411", "1 (555) 111-2224", "12125551234", "5551115555 extension 123", "(555) 111-5556"], valid: 6 },
  { name: "skips invalid phone rows", phones: ["5551234567", "123", "555-1234 x5"], valid: 1 },
  { name: "accepts all valid phone formats", phones: ["2125551234", "212-555-1235", "(212) 555-1236", "12125551237", "1-212-555-1238", "212 555 1239", ""], valid: 7 },
];

for (const scenario of cases) {
  test(`Parent import ${scenario.name}`, async ({ page }) => {
    await login(page);
    const team = await createTeam(page);
    await page.goto("/coach/my-team");
    await page.getByRole("combobox", { name: "Team", exact: true }).selectOption(team.id);
    await page.getByRole("button", { name: "Parents", exact: true }).click();
    await page.getByRole("button", { name: "Import Parents", exact: true }).click();
    const modal = page.locator(".coach-import-users-modal");
    const csv = "first,last,email,phone\n" + scenario.phones.map((phone, i) => `Parent${i},Example,parent${i}@example.com,${phone}`).join("\n");
    await modal.getByLabel("Parent file").setInputFiles({ name: "parents.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(modal.getByText(`Preview (${scenario.phones.length} rows)`, { exact: true })).toBeVisible();
    await modal.getByLabel("Shared temporary password (optional)").fill("TempPass123");
    const responsePromise = page.waitForResponse(r => r.url().includes("/api/coach/parents/import") && r.request().method() === "POST");
    await modal.getByRole("button", { name: "Import Parents", exact: true }).click();
    const response = await responsePromise;
    expect(response.ok(), await response.text()).toBeTruthy();
    const result = await response.json();
    expect(result.createdCount).toBe(scenario.valid);
    expect(result.failedRows).toHaveLength(scenario.phones.length - scenario.valid);
    if (result.failedRows.length) {
      await expect(modal.getByText("Fix these rows", { exact: true })).toBeVisible();
      for (const failure of result.failedRows) expect(failure.reason).toContain("Phone must be a 10-digit phone number");
    } else {
      await expect(modal).not.toBeVisible();
    }
    const db = testDb();
    try {
      const parents = await db.user.findMany({ where: { role: "PARENT", teamId: team.id }, orderBy: { username: "asc" } });
      expect(parents).toHaveLength(scenario.valid);
      for (const parent of parents) {
        const index = Number(parent.email.match(/parent(\d+)@/)![1]);
        const digits = scenario.phones[index].replace(/\D/g, "");
        expect(parent.phone).toBe(digits ? `+${digits.length === 10 ? "1" : ""}${digits}` : "");
        expect(parent.mustResetPassword).toBe(true);
      }
    } finally { await db.$disconnect(); }
  });
}
