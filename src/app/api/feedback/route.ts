import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { feedbackBodySchema, feedbackError, feedbackIdentity, feedbackViewer, legacySharedFeedbackId, lockVisibleFeedbackMessage, privateFeedbackId, visibleFeedbackIds } from "@/lib/feedback";
import { getUserDisplayName } from "@/lib/userName";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await feedbackViewer();
    const isAdmin = user.role === "ADMIN";
    const ids = isAdmin ? undefined : [...await visibleFeedbackIds(db, user.id)];
    const messages = await db.feedbackMessage.findMany({
      where: { deletedAt: null, ...(ids && { id: { in: ids } }) },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        author: { select: { team: { select: { symbol: true, name: true } } } },
        reactions: {
          where: isAdmin ? undefined : { OR: [{ userId: user.id }, { user: { role: "ADMIN" } }] },
          include: { user: { select: { firstName: true, lastName: true, username: true } } },
        },
      },
    });
    const messageIds = new Set(messages.map(message => message.id));
    return NextResponse.json({ viewerId: user.id, isAdmin, thread: {
      id: privateFeedbackId,
      messages: messages.map(({ author, reactions, ...message }) => ({
        ...message,
        replyToId: message.replyToId && messageIds.has(message.replyToId) ? message.replyToId : null,
        teamLabel: message.authorRole === "ADMIN" ? null : author?.team?.symbol ?? author?.team?.name ?? null,
        reactions: reactions.map(r => ({ userId: r.userId, emoji: r.emoji, name: getUserDisplayName(r.user) })),
      })),
    } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return feedbackError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await feedbackViewer();
    const { body, replyToId } = z.object({ body: feedbackBodySchema, replyToId: z.string().min(1).optional() }).parse(await request.json());
    const identity = await feedbackIdentity(user.id);
    const threadId = await db.$transaction(async tx => {
      const target = replyToId ? await lockVisibleFeedbackMessage(tx, user, replyToId) : null;
      const threadId = target && target.threadId !== legacySharedFeedbackId ? target.threadId : privateFeedbackId;
      await tx.feedbackThread.upsert({
        where: { id: threadId },
        create: { id: threadId, subject: "App feedback", authorName: "Coaches and admins" },
        update: { updatedAt: new Date() },
      });
      await tx.feedbackMessage.create({ data: {
        threadId, body, replyToId, authorId: user.id,
        authorName: identity.authorName, authorRole: user.role,
      } });
      return threadId;
    });
    return NextResponse.json({ id: threadId }, { status: 201 });
  } catch (error) { return feedbackError(error); }
}
