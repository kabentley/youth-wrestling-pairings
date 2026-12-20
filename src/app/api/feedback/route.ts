import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { feedbackBodySchema, feedbackError, feedbackIdentity, feedbackViewer } from "@/lib/feedback";
import { getUserDisplayName } from "@/lib/userName";

export const dynamic = "force-dynamic";
const sharedId = "shared-app-feedback";

export async function GET() {
  try {
    const user = await feedbackViewer();
    const thread = await db.feedbackThread.findUnique({
      where: { id: sharedId },
      include: { messages: {
        where: { deletedAt: null },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: {
          author: { select: { team: { select: { symbol: true, name: true } } } },
          reactions: { include: { user: { select: { firstName: true, lastName: true, username: true } } } },
        },
      } },
    });
    return NextResponse.json({ viewerId: user.id, thread: thread ? {
      ...thread,
      messages: thread.messages.map(({ author, reactions, ...message }) => ({
        ...message,
        teamLabel: message.authorRole === "ADMIN" ? null : author?.team?.symbol ?? author?.team?.name ?? null,
        reactions: reactions.map(r => ({ userId: r.userId, emoji: r.emoji, name: getUserDisplayName(r.user) })),
      })),
    } : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return feedbackError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await feedbackViewer();
    const { body, replyToId } = z.object({ body: feedbackBodySchema, replyToId: z.string().min(1).optional() }).parse(await request.json());
    const identity = await feedbackIdentity(user.id);
    await db.$transaction(async tx => {
      if (replyToId && !await tx.feedbackMessage.findFirst({ where: { id: replyToId, threadId: sharedId, deletedAt: null } })) {
        throw new Error("NOT_FOUND");
      }
      await tx.feedbackThread.upsert({
        where: { id: sharedId },
        create: { id: sharedId, subject: "App feedback", authorName: "Coaches and admins" },
        update: { updatedAt: new Date() },
      });
      await tx.feedbackMessage.create({ data: {
        threadId: sharedId, body, replyToId, authorId: user.id,
        authorName: identity.authorName, authorRole: user.role,
      } });
    });
    return NextResponse.json({ id: sharedId }, { status: 201 });
  } catch (error) { return feedbackError(error); }
}
