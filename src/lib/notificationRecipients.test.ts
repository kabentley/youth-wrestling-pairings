import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  users: vi.fn(),
  meet: vi.fn(),
  log: vi.fn(),
}));

vi.mock("./db", () => ({
  db: {
    user: { findMany: mocks.users },
    meet: { findUnique: mocks.meet },
    league: { findFirst: vi.fn().mockResolvedValue({ emailDeliveryMode: "log" }) },
    bout: { findMany: vi.fn().mockResolvedValue([]) },
    notificationLog: { create: mocks.log },
  },
}));

import {
  countMeetAttendeeMessageRecipients,
  notifyMeetAttendeesMessage,
  notifyMeetPublished,
  notifyMeetReadyForAttendance,
} from "./notifications";

const roles = ["PARENT", "COACH", "TABLE_WORKER", "ADMIN"];
const teamFilter = { teamId: { in: ["team"] } };
const attendanceFilter = {
  meetStatuses: { some: { meetId: "meet", status: { in: ["COMING", "LATE", "EARLY"] } } },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ENABLE_NOTIFICATION_LOGGING", "true");
  mocks.meet.mockResolvedValue({
    id: "meet",
    name: "Test meet",
    date: new Date("2026-12-12T00:00:00Z"),
    status: "PUBLISHED",
    sendNotificationsToParents: true,
    meetTeams: [{ teamId: "team", team: { name: "Team", symbol: "T" } }],
  });
  mocks.users.mockResolvedValue(roles.map((role) => ({
    id: role,
    role,
    username: role,
    email: `${role.toLowerCase()}@example.com`,
    teamId: "team",
    team: { name: "Team", symbol: "T" },
    children: [{ wrestler: {
      id: `child-${role}`, first: "Child", last: role,
      teamId: "team", team: { name: "Team", symbol: "T" },
    } }],
  })));
});

describe("child-related notification recipients", () => {
  it.each(["attendance", "published", "attending", "roster"] as const)(
    "includes every role in %s emails while preserving child eligibility",
    async (kind) => {
      if (kind === "attendance") {
        const meet = await mocks.meet();
        mocks.meet.mockResolvedValue({ ...meet, status: "ATTENDANCE" });
      }
      const summary = kind === "attendance"
        ? await notifyMeetReadyForAttendance("meet")
        : kind === "published"
          ? await notifyMeetPublished("meet")
          : await notifyMeetAttendeesMessage("meet", {
              subject: "Meet update", body: "Update", audience: kind,
            });

      const childFilter = kind === "attending" ? attendanceFilter : teamFilter;
      const query = mocks.users.mock.calls[0][0];
      expect(query.where).toEqual({
        ...(kind === "attendance" || kind === "roster" ? teamFilter : {}),
        children: { some: { wrestler: childFilter } },
      });
      expect(query.select.children.where).toEqual({ wrestler: childFilter });
      expect(summary).toMatchObject({ recipients: 4, attempted: 4, logged: 4, failed: 0 });
      const deliveries = mocks.log.mock.calls
        .map(([input]) => input.data)
        .filter((entry) => entry.channel === "email");
      expect(deliveries.map((entry) => entry.userId)).toEqual(roles);
      for (const delivery of deliveries) {
        expect(delivery.recipient).toBe(`${delivery.userId.toLowerCase()}@example.com`);
      }
    },
  );

  it.each(["attending", "roster"] as const)("uses the same eligible audience in the %s preview", async (audience) => {
    expect(await countMeetAttendeeMessageRecipients("meet", audience)).toBe(4);
    expect(mocks.users.mock.calls[0][0].where).toEqual({
      ...(audience === "roster" ? teamFilter : {}),
      children: { some: { wrestler: audience === "roster" ? teamFilter : attendanceFilter } },
    });
    expect(mocks.log).not.toHaveBeenCalled();
  });
});
