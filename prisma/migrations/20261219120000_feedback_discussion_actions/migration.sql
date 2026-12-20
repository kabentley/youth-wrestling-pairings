ALTER TABLE "FeedbackMessage" ADD COLUMN "replyToId" TEXT;
ALTER TABLE "FeedbackMessage" ADD COLUMN "editedAt" TIMESTAMP(3);
ALTER TABLE "FeedbackMessage" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "FeedbackMessage" ADD CONSTRAINT "FeedbackMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "FeedbackMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "FeedbackReaction" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "messageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "emoji" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeedbackReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "FeedbackMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FeedbackReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FeedbackReaction_messageId_userId_emoji_key" ON "FeedbackReaction"("messageId", "userId", "emoji");
CREATE INDEX "FeedbackReaction_userId_idx" ON "FeedbackReaction"("userId");
