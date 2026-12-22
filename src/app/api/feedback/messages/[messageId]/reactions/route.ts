import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { feedbackError, feedbackViewer, lockVisibleFeedbackMessage } from "@/lib/feedback";
import { feedbackReactionChoices } from "@/lib/feedbackReactions";

export async function POST(request: Request, { params }: { params: Promise<{ messageId: string }> }) {
  try {
    const user = await feedbackViewer();
    const { messageId } = await params;
    // Existing retired reactions remain visible and removable by their owner.
    const { emoji, active } = z.discriminatedUnion("active", [
      z.object({ emoji: z.enum(feedbackReactionChoices), active: z.literal(true) }),
      z.object({ emoji: z.string().min(1).max(32), active: z.literal(false) }),
    ]).parse(await request.json());
    await db.$transaction(async tx => {
      await lockVisibleFeedbackMessage(tx, user, messageId);
      if (active) {
        await tx.feedbackReaction.upsert({
          where: { messageId_userId_emoji: { messageId, userId: user.id, emoji } },
          create: { messageId, userId: user.id, emoji }, update: {},
        });
      } else {
        await tx.feedbackReaction.deleteMany({ where: { messageId, userId: user.id, emoji } });
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return feedbackError(error); }
}
