import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ find: vi.fn(), release: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { meet: { findUnique: mocks.find, updateMany: mocks.release } } }));
import { getMeetCoordinatorAccess } from "./meetCoordinator";
const now = new Date("2026-12-19T17:00:00Z");
const meet = () => ({ deletedAt: null as Date | null, homeTeamId: "home", homeTeam: { headCoachId: "head" }, meetTeams: [{ teamId: "home" }, { teamId: "away" }], coordinatorAccesses: [{ userId: "assistant", revokedAt: null as Date | null, user: { role: "COACH", teamId: "home" } }] });
describe("same-team coordinator access", () => {
  beforeEach(() => vi.clearAllMocks());
  it("grants home-team coaches access without an expiration", async () => {
    mocks.find.mockResolvedValue(meet());
    expect((await getMeetCoordinatorAccess("meet", "assistant")).isDelegatedCoordinator).toBe(true);
  });
  it.each(["revoked", "away team", "changed role", "deleted meet"])("denies %s grants", async reason => {
    const row = meet();
    if (reason === "revoked") row.coordinatorAccesses[0].revokedAt = now;
    if (reason === "away team") row.coordinatorAccesses[0].user.teamId = "away";
    if (reason === "changed role") row.coordinatorAccesses[0].user.role = "PARENT";
    if (reason === "deleted meet") row.deletedAt = now;
    mocks.find.mockResolvedValue(row);
    expect((await getMeetCoordinatorAccess("meet", "assistant")).isCoordinator).toBe(false);
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("keeps read checks side-effect free when delegation ends", async () => {
    const row = meet();
    row.coordinatorAccesses[0].user.teamId = "away";
    mocks.find.mockResolvedValue(row);
    expect(await getMeetCoordinatorAccess("meet", "assistant")).toMatchObject({
      isCoordinator: false,
      delegationEnded: true,
    });
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("keeps the original coordinator independent of revoked grants", async () => {
    const row = meet(); row.homeTeam.headCoachId = "assistant"; row.coordinatorAccesses[0].revokedAt = now;
    mocks.find.mockResolvedValue(row);
    expect(await getMeetCoordinatorAccess("meet", "assistant")).toMatchObject({ isCoordinator: true, isOriginalCoordinator: true, delegationEnded: false });
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("does not grant authority on another meet", async () => {
    const row = meet(); row.coordinatorAccesses = [];
    mocks.find.mockResolvedValue(row);
    expect((await getMeetCoordinatorAccess("other-meet", "assistant")).isCoordinator).toBe(false);
  });
});
