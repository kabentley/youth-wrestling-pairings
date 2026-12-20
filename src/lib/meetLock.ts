import { db } from "@/lib/db";
import { getMeetCoordinatorAccess } from "@/lib/meetCoordinator";
import { normalizeMeetPhase } from "@/lib/meetPhase";

/** Server-side lock lifetime for a meet (milliseconds). */
export const MEET_LOCK_TTL_MS = 2 * 60 * 1000;

type MeetLockInfo = {
  lockedByUsername: string | null;
  lockExpiresAt: Date | null;
};

type MeetLockErrorPayload = {
  status: number;
  body: Record<string, unknown>;
};

/**
 * Ensures the current user holds the meet lock.
 *
 * - If the stored lock is expired, it is cleared and the request is allowed to continue.
 * - If another user holds the lock, throws `MEET_LOCKED` with display metadata.
 * - If no lock exists, throws `MEET_LOCK_REQUIRED`.
 *
 * Callers typically map these errors to `409` responses via `getMeetLockError`.
 */
export async function requireMeetLock(meetId: string, userId: string, userRole?: string) {
  const now = new Date();
  const access = await getMeetCoordinatorAccess(meetId, userId);
  const meet = await db.meet.findUnique({
    where: { id: meetId },
    select: {
      lockedById: true,
      lockExpiresAt: true,
      lockedBy: { select: { username: true } },
      deletedAt: true,
      status: true,
      homeTeam: { select: { headCoachId: true } },
    },
  });

  if (!meet || meet.deletedAt) {
    const err = new Error("MEET_NOT_FOUND");
    throw err;
  }

  const meetStatus = normalizeMeetPhase(meet.status);
  if (access.delegationEnded && userRole !== "ADMIN") {
    const ordinaryGrant = await db.meetLockAccess.findUnique({ where: { meetId_userId: { meetId, userId } } });
    if (meetStatus !== "DRAFT" || !access.isParticipatingCoach || (access.hasAssignedCoordinator && !ordinaryGrant)) {
      if (meet.lockedById === userId) {
        await db.meet.updateMany({
          where: { id: meetId, lockedById: userId },
          data: { lockedById: null, lockedAt: null, lockExpiresAt: null },
        });
      }
      throw new Error("MEET_DELEGATION_ENDED");
    }
  }
  const canEditThisPhase =
    meetStatus === "DRAFT" ||
    userRole === "ADMIN" ||
    access.isCoordinator;
  const hasImplicitCheckinLock =
    meetStatus === "READY_FOR_CHECKIN" &&
    (userRole === "ADMIN" || access.isCoordinator);

  if (userRole && !canEditThisPhase) {
    const err = new Error("MEET_EDIT_FORBIDDEN");
    throw err;
  }

  if (hasImplicitCheckinLock) {
    return;
  }

  if (meet.lockExpiresAt && meet.lockExpiresAt < now) {
    await db.meet.update({
      where: { id: meetId },
      data: { lockedById: null, lockedAt: null, lockExpiresAt: null },
    });
    return;
  }
  if (meet.lockedById && !meet.lockExpiresAt) {
    await db.meet.update({
      where: { id: meetId },
      data: { lockedById: null, lockedAt: null, lockExpiresAt: null },
    });
    return;
  }

  if (meet.lockedById && meet.lockedById !== userId) {
    const err = new Error("MEET_LOCKED") as Error & MeetLockInfo;
    err.lockedByUsername = meet.lockedBy?.username ?? "another user";
    err.lockExpiresAt = meet.lockExpiresAt ?? null;
    throw err;
  }

  if (!meet.lockedById) {
    const err = new Error("MEET_LOCK_REQUIRED");
    throw err;
  }
}

/**
 * Converts a thrown lock error into an HTTP-friendly payload.
 *
 * Returns `null` if the error is not a known meet-lock condition.
 */
export function getMeetLockError(err: unknown): MeetLockErrorPayload | null {
  if (!(err instanceof Error)) return null;
  if (err.message === "MEET_DELEGATION_ENDED") {
    return { status: 403, body: { error: "Coordinator access has been revoked." } };
  }
  if (err.message === "MEET_NOT_FOUND") {
    return { status: 404, body: { error: "Meet not found" } };
  }
  if (err.message === "MEET_LOCK_REQUIRED") {
    return { status: 409, body: { error: "Meet lock required" } };
  }
  if (err.message === "MEET_LOCKED") {
    const info = err as Error & MeetLockInfo;
    return {
      status: 409,
      body: {
        error: "Meet is locked",
        lockedByUsername: info.lockedByUsername ?? null,
        lockExpiresAt: info.lockExpiresAt ?? null,
      },
    };
  }
  if (err.message === "MEET_EDIT_FORBIDDEN") {
    return {
      status: 403,
      body: { error: "Only the Meet Coordinator or an admin can edit this meet after Draft." },
    };
  }
  return null;
}
