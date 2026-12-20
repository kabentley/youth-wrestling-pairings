import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { feedbackBodySchema, feedbackError, feedbackViewer } from "@/lib/feedback";

type Context = { params: Promise<{ messageId: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const user = await feedbackViewer();
    const { messageId } = await context.params;
    const { body } = z.object({ body: feedbackBodySchema }).parse(await request.json());
    const result = await db.feedbackMessage.updateMany({
      where: { id: messageId, threadId: "shared-app-feedback", authorId: user.id, deletedAt: null },
      data: { body, editedAt: new Date() },
    });
    if (!result.count) throw new Error("NOT_FOUND");
    return NextResponse.json({ ok: true });
  } catch (error) { return feedbackError(error); }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const user = await feedbackViewer();
    const { messageId } = await context.params;
    await db.$transaction(async tx => {
      const result = await tx.feedbackMessage.updateMany({
        where: { id: messageId, threadId: "shared-app-feedback", authorId: user.id, deletedAt: null },
        data: { body: "", deletedAt: new Date() },
      });
      if (!result.count) throw new Error("NOT_FOUND");
      await tx.feedbackReaction.deleteMany({ where: { messageId } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return feedbackError(error); }
}
