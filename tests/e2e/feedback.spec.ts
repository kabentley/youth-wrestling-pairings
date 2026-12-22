import { test, expect, type Page } from "@playwright/test";

import { resetDb, login, testDb } from "./helpers";

test.beforeEach(resetDb);

async function signIn(page: Page, username: string) {
  await page.goto("/auth/signin");
  await page.getByRole("textbox", { name: "Username (not email address)" }).fill(username);
  await page.getByLabel("Password", { exact: true }).fill("admin1234");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth\/signin/);
}

test("coaches see only their feedback and replies, while admins see every conversation", async ({ page, browser }) => {
  test.setTimeout(120000);
  const db = testDb();
  const contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext(), browser.newContext()]);
  try {
    const admin = await db.user.findUniqueOrThrow({ where: { username: "admin" } });
    for (const [username, role] of [["coach", "COACH"], ["othercoach", "COACH"], ["parent", "PARENT"], ["tableworker", "TABLE_WORKER"]] as const) {
      await db.user.create({ data: { username, role, firstName: username, lastName: "Test", email: username + "@example.com", phone: "", passwordHash: admin.passwordHash, emailVerified: new Date() } });
    }
    const coach = await contexts[0].newPage();
    const other = await contexts[1].newPage();
    await signIn(coach, "coach");
    await coach.goto("/feedback");
    const comment = coach.getByLabel("Comment", { exact: true });
    const description = coach.getByText("Report a problem, suggest an improvement, or ask a question about the app.");
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await coach.setViewportSize(viewport);
      await expect(comment).toBeInViewport();
      const [descriptionBox, commentBox] = await Promise.all([description.boundingBox(), comment.boundingBox()]);
      expect(commentBox!.y - (descriptionBox!.y + descriptionBox!.height)).toBeLessThan(60);
    }
    await coach.getByLabel("Comment", { exact: true }).fill("The mat labels are hard to read.");
    await coach.getByRole("button", { name: "Post comment" }).click();
    await expect(coach.getByRole("status")).toHaveText("Comment posted.");
    const original = await db.feedbackMessage.findFirstOrThrow({ where: { body: "The mat labels are hard to read." } });
    expect(original.threadId).toBe("private-app-feedback");
    await db.feedbackThread.create({ data: { id: "shared-app-feedback", subject: "App feedback", authorName: "Coaches and admins" } });
    await db.feedbackMessage.update({ where: { id: original.id }, data: { threadId: "shared-app-feedback" } });
    await signIn(other, "othercoach");
    await other.goto("/feedback");
    const otherDiscussion = other.getByRole("list", { name: "Discussion" });
    await expect(other.getByLabel("Comment", { exact: true })).toBeVisible();
    await expect(otherDiscussion).toHaveCount(0);
    await other.getByLabel("Comment", { exact: true }).fill("I noticed that too.");
    await other.getByRole("button", { name: "Post comment" }).click();
    await expect(other.getByRole("status")).toHaveText("Comment posted.");
    await login(page);
    await page.goto("/feedback");
    const adminDiscussion = page.getByRole("list", { name: "Discussion" });
    await expect(adminDiscussion).toContainText("I noticed that too.");
    await adminDiscussion.getByRole("listitem").filter({ hasText: "The mat labels are hard to read." }).getByRole("button", { name: "Reply", exact: true }).click();
    await page.getByLabel("Comment", { exact: true }).fill("Thanks, I will take a look.");
    await page.getByRole("button", { name: "Post comment" }).click();
    await expect(page.getByRole("status")).toHaveText("Comment posted.");
    await coach.reload();
    const discussion = coach.getByRole("list", { name: "Discussion" });
    await expect(discussion).toContainText("Thanks, I will take a look.");
    const [lastMessageBox, composerBox] = await Promise.all([
      discussion.getByRole("listitem").last().boundingBox(),
      comment.boundingBox(),
    ]);
    const composerGap = composerBox!.y - (lastMessageBox!.y + lastMessageBox!.height);
    expect(composerGap).toBeGreaterThanOrEqual(0);
    expect(composerGap).toBeLessThan(40);
    await other.reload();
    await expect(otherDiscussion).toContainText("I noticed that too.");
    await expect(otherDiscussion).not.toContainText("Thanks, I will take a look.");
    const adminComment = discussion.getByRole("listitem").filter({ hasText: "Thanks, I will take a look." });
    await expect(adminComment).toHaveCSS("background-color", "rgb(239, 246, 255)");
    await expect(adminComment).toHaveCSS("border-left-color", "rgb(37, 99, 235)");
    await expect(page.getByRole("listitem").filter({ hasText: "Thanks, I will take a look." }))
      .toHaveCSS("border-left-color", "rgb(37, 99, 235)");
    await expect(discussion).toContainText("coach Test");
    await expect(discussion).not.toContainText("othercoach Test");
    await expect(discussion.locator("time")).toHaveCount(2);
    for (const time of await discussion.locator("time").all()) {
      await expect(time).toHaveAttribute("datetime", /\d{4}-\d{2}-\d{2}T/);
      await expect(time).not.toContainText("Eastern");
    }
    expect(await db.feedbackThread.count()).toBe(2);
    const messages = await db.feedbackMessage.findMany({ orderBy: { createdAt: "asc" } });
    expect(messages.map(m => m.authorRole)).toEqual(["COACH", "COACH", "ADMIN"]);
    expect(messages.map(m => m.threadId)).toEqual(["shared-app-feedback", "private-app-feedback", "private-app-feedback"]);
    expect(messages[2].authorId).toBe(admin.id);
    expect(messages[2].replyToId).toBe(messages[0].id);
    for (const message of [messages[0], messages[2]]) {
      expect((await other.request.post("/api/feedback", { data: { body: "Cross-coach reply", replyToId: message.id } })).status()).toBe(404);
      expect((await other.request.patch(`/api/feedback/messages/${message.id}`, { data: { body: "Cross-coach edit" } })).status()).toBe(404);
      expect((await other.request.delete(`/api/feedback/messages/${message.id}`)).status()).toBe(404);
      expect((await other.request.post(`/api/feedback/messages/${message.id}/reactions`, { data: { emoji: "👍", active: true } })).status()).toBe(404);
    }
    expect((await coach.request.post("/api/feedback", { data: { body: "   " } })).status()).toBe(400);
    expect((await coach.request.post("/api/feedback", { data: { body: "x".repeat(10001) } })).status()).toBe(400);
    for (const [index, username] of [[2, "parent"], [3, "tableworker"]] as const) {
      const viewer = await contexts[index].newPage();
      await signIn(viewer, username);
      expect((await viewer.request.get("/api/feedback")).status()).toBe(403);
      expect((await viewer.request.post("/api/feedback", { data: { body: "Blocked" } })).status()).toBe(403);
      expect((await viewer.request.patch(`/api/feedback/messages/${messages[0].id}`, { data: { body: "Blocked" } })).status()).toBe(403);
      expect((await viewer.request.delete(`/api/feedback/messages/${messages[0].id}`)).status()).toBe(403);
      expect((await viewer.request.post(`/api/feedback/messages/${messages[0].id}/reactions`, { data: { emoji: "👍", active: true } })).status()).toBe(403);
      await expect(viewer.getByRole("link", { name: "Feedback", exact: true })).toHaveCount(0);
    }
    await db.feedbackMessage.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ threadId: messages[2].threadId, replyToId: messages[2].id, authorId: admin.id, authorName: "Test admin", authorRole: "ADMIN", body: "Scrolling test comment " + i })) });
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await coach.setViewportSize(viewport);
      await coach.reload();
      await expect(discussion.getByRole("listitem")).toHaveCount(27);
      await expect(discussion.getByRole("listitem").last()).toBeInViewport();
      const scrollPosition = await discussion.evaluate(el => ({ top: el.scrollTop, remaining: el.scrollHeight - el.clientHeight - el.scrollTop }));
      expect(scrollPosition.top).toBeGreaterThan(0);
      expect(Math.abs(scrollPosition.remaining)).toBeLessThanOrEqual(1);

      await discussion.evaluate(el => { el.scrollTop = 0; });
      await coach.getByLabel("Comment", { exact: true }).fill("Draft for layout check");
      expect(await discussion.evaluate(el => el.scrollTop)).toBe(0);
      const box = await coach.getByLabel("Comment", { exact: true }).boundingBox();
      const button = await coach.getByRole("button", { name: "Post comment" }).boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(button!.y + button!.height).toBeLessThanOrEqual(viewport.height);
    }
    await coach.setViewportSize({ width: 390, height: 844 });
    expect(await coach.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await page.request.delete(`/api/feedback/messages/${messages[0].id}`)).ok()).toBe(true);
    await coach.reload();
    await expect(discussion).toContainText("Thanks, I will take a look.");
    await expect(discussion).not.toContainText("The mat labels are hard to read.");
    await other.reload();
    await expect(otherDiscussion).not.toContainText("Thanks, I will take a look.");
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await db.$disconnect();
  }
});
