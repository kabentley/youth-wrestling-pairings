import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "./db";
import { requireAnyRole } from "./rbac";
import { getUserDisplayName } from "./userName";

export const feedbackBodySchema = z.string().trim().min(1, "Please enter a message.").max(10000);
export const privateFeedbackId = "private-app-feedback";
export const legacySharedFeedbackId = "shared-app-feedback";

const appFeedbackThreadIds = [legacySharedFeedbackId, privateFeedbackId];

type FeedbackViewer = { id: string; role: string };

export async function visibleFeedbackIds(db: Prisma.TransactionClient, coachId: string, threadId?: string) {
  // Deleted messages still establish the audience for surviving replies.
  const threadFilter = threadId && (appFeedbackThreadIds.includes(threadId) ? { in: appFeedbackThreadIds } : threadId);
  const messages = await db.feedbackMessage.findMany({
    where: { threadId: threadFilter },
    select: { id: true, authorId: true, authorRole: true, replyToId: true, threadId: true, thread: { select: { authorId: true } } },
  });
  const visible = new Set<string>();
  const queue: typeof messages = [];
  const replies = new Map<string, typeof messages>();

  for (const message of messages) {
    if (message.authorId === coachId ||
        (message.authorRole === "ADMIN" && !message.replyToId && message.thread.authorId === coachId)) {
      visible.add(message.id);
      queue.push(message);
    }
    if (message.authorRole === "ADMIN" && message.replyToId) {
      const children = replies.get(message.replyToId) ?? [];
      children.push(message);
      replies.set(message.replyToId, children);
    }
  }

  for (const parent of queue) {
    for (const child of replies.get(parent.id) ?? []) {
      // A new reply to an old shared post lives outside the old release's feed.
      const sameConversation = child.threadId === parent.threadId ||
        (parent.threadId === legacySharedFeedbackId && child.threadId === privateFeedbackId);
      if (!sameConversation || visible.has(child.id)) continue;
      visible.add(child.id);
      queue.push(child);
    }
  }
  return visible;
}

export async function lockVisibleFeedbackMessage(tx: Prisma.TransactionClient, user: FeedbackViewer, id: string) {
  const message = await tx.feedbackMessage.findFirst({ where: { id, deletedAt: null }, select: { threadId: true } });
  if (!message || (user.role !== "ADMIN" && !(await visibleFeedbackIds(tx, user.id, message.threadId)).has(id))) {
    throw new Error("NOT_FOUND");
  }
  // Serialize replies and reactions with deletion of their target.
  const locked = await tx.feedbackMessage.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: null } });
  if (!locked.count) throw new Error("NOT_FOUND");
  return message;
}

export async function feedbackViewer() {
  const { user } = await requireAnyRole(["COACH", "ADMIN"]);
  return user;
}

export async function feedbackIdentity(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { firstName: true, lastName: true, username: true, team: { select: { name: true, symbol: true } } },
  });
  return { authorName: getUserDisplayName(user), teamLabel: user.team?.symbol ?? user.team?.name ?? null };
}

export function feedbackError(error: unknown) {
  if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid feedback." }, { status: 400 });
  if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const code = error instanceof Error ? error.message : "";
  if (["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"].includes(code)) {
    return NextResponse.json({ error: code === "NOT_FOUND" ? "Feedback not found." : "You do not have access to this feedback." }, { status: code === "UNAUTHORIZED" ? 401 : code === "FORBIDDEN" ? 403 : 404 });
  }
  console.error("Feedback request failed", error);
  return NextResponse.json({ error: "Unable to save or load feedback. Please try again." }, { status: 500 });
}
