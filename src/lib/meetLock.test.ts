import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMeetCoordinatorAccess: vi.fn(),
  meetFindUnique: vi.fn(),
  meetUpdate: vi.fn(),
  meetUpdateMany: vi.fn(),
  lockAccessFindUnique: vi.fn(),
}));

vi.mock("@/lib/meetCoordinator", () => ({
  getMeetCoordinatorAccess: mocks.getMeetCoordinatorAccess,
}));

vi.mock("@/lib/meetPhase", () => vi.importActual("./meetPhase"));

vi.mock("@/lib/db", () => ({
  db: {
    meet: {
      findUnique: mocks.meetFindUnique,
      update: mocks.meetUpdate,
      updateMany: mocks.meetUpdateMany,
    },
    meetLockAccess: {
      findUnique: mocks.lockAccessFindUnique,
    },
  },
}));

import { requireMeetLock } from "./meetLock";

const future = new Date(Date.now() + 60_000);

describe("requireMeetLock with ended coordinator delegation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getMeetCoordinatorAccess.mockResolvedValue({
      isOriginalCoordinator: false,
      isDelegatedCoordinator: false,
      isCoordinator: false,
      delegationEnded: true,
      isParticipatingCoach: true,
      hasAssignedCoordinator: true,
    });
    mocks.meetUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("keeps lock when a former deputy holds ordinary edit access during Draft", async () => {
    mocks.meetFindUnique.mockResolvedValue({
      lockedById: "assistant",
      lockExpiresAt: future,
      lockedBy: { username: "assistant" },
      deletedAt: null,
      status: "DRAFT",
      homeTeam: { headCoachId: "head" },
    });
    mocks.lockAccessFindUnique.mockResolvedValue({ meetId: "meet-1", userId: "assistant" });

    await expect(requireMeetLock("meet-1", "assistant", "COACH")).resolves.toBeUndefined();
    expect(mocks.meetUpdateMany).not.toHaveBeenCalled();
  });

  it("clears the user's lock and rejects when lacking ordinary edit access", async () => {
    mocks.meetFindUnique.mockResolvedValue({
      lockedById: "assistant",
      lockExpiresAt: future,
      lockedBy: { username: "assistant" },
      deletedAt: null,
      status: "DRAFT",
      homeTeam: { headCoachId: "head" },
    });
    mocks.lockAccessFindUnique.mockResolvedValue(null);

    await expect(requireMeetLock("meet-1", "assistant", "COACH")).rejects.toThrow("MEET_DELEGATION_ENDED");
    expect(mocks.meetUpdateMany).toHaveBeenCalledWith({
      where: { id: "meet-1", lockedById: "assistant" },
      data: { lockedById: null, lockedAt: null, lockExpiresAt: null },
    });
  });

  it("clears the user's lock and rejects past Draft even with ordinary edit access", async () => {
    mocks.meetFindUnique.mockResolvedValue({
      lockedById: "assistant",
      lockExpiresAt: future,
      lockedBy: { username: "assistant" },
      deletedAt: null,
      status: "READY_FOR_CHECKIN",
      homeTeam: { headCoachId: "head" },
    });
    mocks.lockAccessFindUnique.mockResolvedValue({ meetId: "meet-1", userId: "assistant" });

    await expect(requireMeetLock("meet-1", "assistant", "COACH")).rejects.toThrow("MEET_DELEGATION_ENDED");
    expect(mocks.meetUpdateMany).toHaveBeenCalledWith({
      where: { id: "meet-1", lockedById: "assistant" },
      data: { lockedById: null, lockedAt: null, lockExpiresAt: null },
    });
  });

  it("does not clear another user's lock when rejecting a former deputy", async () => {
    mocks.meetFindUnique.mockResolvedValue({
      lockedById: "head",
      lockExpiresAt: future,
      lockedBy: { username: "head" },
      deletedAt: null,
      status: "READY_FOR_CHECKIN",
      homeTeam: { headCoachId: "head" },
    });
    mocks.lockAccessFindUnique.mockResolvedValue(null);

    await expect(requireMeetLock("meet-1", "assistant", "COACH")).rejects.toThrow("MEET_DELEGATION_ENDED");
    expect(mocks.meetUpdateMany).not.toHaveBeenCalled();
  });
});
