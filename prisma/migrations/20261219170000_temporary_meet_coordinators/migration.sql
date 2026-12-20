CREATE TABLE "MeetCoordinatorAccess" (
    "meetId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "MeetCoordinatorAccess_pkey" PRIMARY KEY ("meetId", "userId")
);
CREATE INDEX "MeetCoordinatorAccess_userId_idx" ON "MeetCoordinatorAccess"("userId");
ALTER TABLE "MeetCoordinatorAccess" ADD CONSTRAINT "MeetCoordinatorAccess_meetId_fkey" FOREIGN KEY ("meetId") REFERENCES "Meet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MeetCoordinatorAccess" ADD CONSTRAINT "MeetCoordinatorAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
