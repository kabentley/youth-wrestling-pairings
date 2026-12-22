import { test, expect } from "@playwright/test";

import { resetDb, login, testDb } from "./helpers";

test.beforeEach(resetDb);

test("linked replies, owner-only editing, admin deletion, and persistent reactions", async ({ page }) => {
  test.setTimeout(120000);
  const db = testDb();
  try {
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    const coach = await db.user.create({ data: { username: "coach", firstName: "Test", lastName: "Coach", role: "COACH", email: "coach@example.com", phone: "", passwordHash: admin.passwordHash, emailVerified: new Date() } });
    await db.feedbackThread.create({ data: { id: "shared-app-feedback", subject: "App feedback", authorName: "Coaches and admins" } });
    const original = await db.feedbackMessage.create({ data: { threadId: "shared-app-feedback", authorId: coach.id, authorName: "Test Coach", authorRole: "COACH", body: "Could check-in and scratches work together?" } });
    await login(page);
    await page.goto("/feedback");
    const discussion = page.getByRole("list", { name: "Discussion" });
    const first = discussion.getByRole("listitem").first();
    await expect(first).toContainText(original.body);
    await expect(first.getByRole("button", { name: "Edit comment", exact: true })).toHaveCount(0);
    expect((await page.request.patch(`/api/feedback/messages/${original.id}`, { data: { body: "Unauthorized edit" } })).status()).toBe(404);
    await expect(first.getByRole("button", { name: "Delete comment", exact: true })).toBeVisible();
    expect((await page.request.post(`/api/feedback/messages/${original.id}/reactions`, { data: { emoji: "invalid", active: true } })).status()).toBe(400);
    await page.getByLabel("Comment", { exact: true }).fill("My draft reply");
    await first.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(page.getByText("Replying to Test Coach", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Comment", { exact: true })).toHaveValue("My draft reply");
    await page.getByRole("button", { name: "Cancel reply" }).click();
    await expect(page.getByLabel("Comment", { exact: true })).toHaveValue("My draft reply");
    await first.getByRole("button", { name: "Reply", exact: true }).click();
    await page.getByRole("button", { name: "Post comment", exact: true }).click();
    await expect(discussion.getByRole("listitem")).toHaveCount(2);
    const reply = discussion.getByRole("listitem").nth(1);
    await expect(reply.getByRole("button", { name: "View original comment from Test Coach" })).toContainText(original.body);
    await reply.getByRole("button", { name: "View original comment from Test Coach" }).click();
    await expect(first).toBeFocused();
    await reply.getByRole("button", { name: "Edit comment", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Comment", { exact: true }).fill("Updated reply");
    await dialog.getByRole("button", { name: "Save comment" }).click();
    await expect(reply).toContainText("Updated reply");
    await expect(reply.locator("time")).toContainText("Edited");
    await first.getByRole("button", { name: "Add reaction", exact: true }).click();
    await first.getByRole("button", { name: "Add 👍 reaction", exact: true }).click();
    await expect(first.getByRole("button", { name: /Remove 👍 reaction;/ })).toHaveText("👍 1");
    await page.setViewportSize({ width: 390, height: 844 });
    await first.getByRole("button", { name: "Reply", exact: true }).click();
    await page.getByLabel("Comment", { exact: true }).fill("Reply draft");
    await first.getByRole("button", { name: "Add reaction", exact: true }).click();
    await page.reload();
    await expect(first.getByRole("button", { name: /Remove 👍 reaction;/ })).toHaveAttribute("aria-pressed", "true");
    await first.getByRole("button", { name: /Remove 👍 reaction;/ }).click();
    await expect(first.getByRole("button", { name: /Remove 👍 reaction;/ })).toHaveCount(0);
    const savedReply = await db.feedbackMessage.findFirstOrThrow({ where: { authorId: admin.id } });
    expect(savedReply.replyToId).toBe(original.id);
    expect(savedReply.threadId).toBe("private-app-feedback");
    expect(await db.feedbackMessage.count({ where: { threadId: "shared-app-feedback" } })).toBe(1);
    // An idempotent reaction request never duplicates the same person's emoji.
    for (let i = 0; i < 2; i++) expect((await page.request.post(`/api/feedback/messages/${savedReply.id}/reactions`, { data: { emoji: "🙏", active: true } })).ok()).toBe(true);
    expect(await db.feedbackReaction.count({ where: { messageId: savedReply.id } })).toBe(1);
    await page.reload();
    await reply.getByRole("button", { name: "Delete comment", exact: true }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(reply).toContainText("Updated reply");
    await reply.getByRole("button", { name: "Delete comment", exact: true }).click();
    await dialog.getByRole("button", { name: "Delete comment", exact: true }).click();
    await expect(discussion.getByRole("listitem")).toHaveCount(1);
    await expect(discussion).not.toContainText("Comment deleted.");
    const remaining = await (await page.request.get("/api/feedback")).json();
    expect(remaining.thread.messages.some((message: { id: string }) => message.id === savedReply.id)).toBe(false);
    await page.reload();
    await expect(discussion.getByRole("listitem")).toHaveCount(1);
    expect(await db.feedbackReaction.count({ where: { messageId: savedReply.id } })).toBe(0);
    expect((await page.request.post(`/api/feedback/messages/${savedReply.id}/reactions`, { data: { emoji: "👍", active: true } })).status()).toBe(404);
    expect((await page.request.post("/api/feedback", { data: { body: "Reply", replyToId: savedReply.id } })).status()).toBe(404);
    // Replies survive a deleted original, without an empty card or dangling quote.
    await db.feedbackMessage.update({ where: { id: savedReply.id }, data: { body: "Surviving reply", deletedAt: null } });
    await first.getByRole("button", { name: "Delete comment", exact: true }).click();
    await dialog.getByRole("button", { name: "Delete comment", exact: true }).click();
    await expect(discussion).toContainText("Surviving reply");
    await page.reload();
    await expect(discussion.getByRole("listitem")).toHaveCount(1);
    await expect(discussion).toContainText("Surviving reply");
    await expect(discussion).not.toContainText("Could check-in");
    await expect(discussion).not.toContainText("Original comment removed");
    await expect(discussion.getByRole("button", { name: /View original comment/ })).toHaveCount(0);
    for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await page.getByLabel("Comment", { exact: true }).fill("Layout draft");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const box = await page.getByRole("button", { name: "Post comment", exact: true }).boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  } finally { await db.$disconnect(); }
});

test("phone double-tap opens reactions and reply composer remains visible", async ({ browser }) => {
  const db = testDb();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  try {
    await login(page);
    await page.goto("/feedback");
    await page.getByLabel("Comment", { exact: true }).fill("Touch interaction test");
    await page.getByRole("button", { name: "Post comment", exact: true }).tap();
    const message = page.getByRole("list", { name: "Discussion" }).getByRole("listitem").first();
    const bubble = message.getByRole("button", { name: /Comment by/ });
    await bubble.tap();
    await bubble.tap();
    await expect(message.getByRole("group", { name: "Choose a reaction" })).toBeVisible();
    await expect(message.getByRole("group", { name: "Choose a reaction" }).getByRole("button")).toHaveCount(9);
    await expect(message.getByRole("button", { name: "Add 💡 reaction", exact: true })).toHaveAttribute("title", "Good idea");
    await expect(message.getByRole("button", { name: "Add ❤️ reaction", exact: true })).toHaveCount(0);
    await message.getByRole("button", { name: "Add ✅ reaction", exact: true }).tap();
    await expect(message.getByRole("button", { name: /Remove ✅ reaction;/ })).toBeVisible();
    await message.getByRole("button", { name: "Reply", exact: true }).tap();
    await expect(page.getByText("Replying to admin", { exact: true })).toBeVisible();
    const box = await page.getByLabel("Comment", { exact: true }).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await context.close(); await db.$disconnect(); }
});
