import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { feedbackBodySchema, feedbackError, feedbackIdentity, feedbackViewer } from "@/lib/feedback";

export const dynamic = "force-dynamic";
const sharedId = "shared-app-feedback";

export async function GET() {
  try {
    await feedbackViewer();
    const thread = await db.feedbackThread.findUnique({
      where: { id: sharedId },
      include: { messages: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { author: { select: { team: { select: { symbol: true, name: true } } } } },
      } },
    });
    return NextResponse.json({ thread: thread ? {
      ...thread,
      messages: thread.messages.map(({ author, ...message }) => ({
        ...message, teamLabel: author?.team?.symbol ?? author?.team?.name ?? null,
      })),
    } : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return feedbackError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await feedbackViewer();
    const { body } = z.object({ body: feedbackBodySchema }).parse(await request.json());
    const identity = await feedbackIdentity(user.id);
    await db.$transaction(async tx => {
      await tx.feedbackThread.upsert({
        where: { id: sharedId },
        create: { id: sharedId, subject: "App feedback", authorName: "Coaches and admins" },
        update: { updatedAt: new Date() },
      });
      await tx.feedbackMessage.create({ data: {
        threadId: sharedId, body, authorId: user.id,
        authorName: identity.authorName, authorRole: user.role,
      } });
    });
    return NextResponse.json({ id: sharedId }, { status: 201 });
  } catch (error) { return feedbackError(error); }
}
