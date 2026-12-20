import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  userUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  bcryptHash: vi.fn(),
}));

vi.mock("bcryptjs", () => ({
  default: {
    compare: vi.fn(),
    hash: mocks.bcryptHash,
  },
}));

vi.mock("@/lib/rbac", () => ({
  requireSession: mocks.requireSession,
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
    },
  },
}));

import { POST } from "./route";

describe("POST /api/auth/force-reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.bcryptHash.mockResolvedValue("hashed-password");
    mocks.userUpdate.mockResolvedValue({ id: "user-1" });
  });

  it("rejects password resets while acting as another user", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "coach-1",
      session: { actingAs: { expired: false, canReturn: true } },
    });

    const req = new Request("http://localhost/api/auth/force-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "NewPassword!1" }),
    });
    const res = await POST(req);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Passwords cannot be changed while using the app as another user.",
    });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("allows password resets for a normal session", async () => {
    mocks.requireSession.mockResolvedValue({
      userId: "user-1",
      session: { user: { id: "user-1" } },
    });

    const req = new Request("http://localhost/api/auth/force-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "NewPassword!1" }),
    });
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        passwordHash: "hashed-password",
        mustResetPassword: false,
        sessionVersion: { increment: 1 },
      },
    });
  });
});
