import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({
  db: {
    league: {
      findFirst: vi.fn(),
    },
  },
}));

const { evaluateEmailDelivery, parseEmailWhitelist, serializeEmailWhitelist, shouldWriteEmailLog } = await import("./emailDelivery");

describe("parseEmailWhitelist", () => {
  it("normalizes, deduplicates, and splits mixed separators", () => {
    expect(parseEmailWhitelist(" Test@Example.com ;two@example.com\nthree@example.com, test@example.com "))
      .toEqual(["test@example.com", "three@example.com", "two@example.com"]);
  });
});

describe("serializeEmailWhitelist", () => {
  it("stores one normalized email per line", () => {
    expect(serializeEmailWhitelist([" Test@Example.com ", "two@example.com", "test@example.com"]))
      .toBe("test@example.com\ntwo@example.com");
  });
});

describe("shouldWriteEmailLog", () => {
  it("suppresses non-failed email logs in everyone mode", () => {
    expect(shouldWriteEmailLog("all", "SENT")).toBe(false);
    expect(shouldWriteEmailLog("all", "LOGGED")).toBe(false);
    expect(shouldWriteEmailLog("all", "SKIPPED")).toBe(false);
  });

  it("keeps failed email logs in everyone mode", () => {
    expect(shouldWriteEmailLog("all", "FAILED")).toBe(true);
  });

  it("logs all outcomes outside everyone mode", () => {
    expect(shouldWriteEmailLog("log", "SENT")).toBe(true);
    expect(shouldWriteEmailLog("whitelist", "SKIPPED")).toBe(true);
    expect(shouldWriteEmailLog("off", "FAILED")).toBe(true);
  });
});

describe("evaluateEmailDelivery", () => {
  it("rejects missing email addresses", () => {
    expect(evaluateEmailDelivery("  ", { mode: "all", whitelist: [] })).toEqual({
      allowed: false,
      mode: "off",
      reason: "Recipient email is missing.",
    });
  });

  it("blocks delivery when mode is off", () => {
    expect(evaluateEmailDelivery("Parent@Example.com", { mode: "off", whitelist: [] })).toMatchObject({
      allowed: false,
      mode: "off",
      normalizedEmail: "parent@example.com",
    });
  });

  it("returns log-only decision when mode is log", () => {
    expect(evaluateEmailDelivery("Parent@Example.com", { mode: "log", whitelist: [] })).toMatchObject({
      allowed: false,
      mode: "log",
      normalizedEmail: "parent@example.com",
    });
  });

  it("allows delivery to any valid email when mode is all", () => {
    expect(evaluateEmailDelivery("Parent@Example.com", { mode: "all", whitelist: [] })).toEqual({
      allowed: true,
      mode: "all",
      normalizedEmail: "parent@example.com",
      whitelist: [],
    });
  });

  it("enforces normalized whitelist membership", () => {
    const settings = { mode: "whitelist" as const, whitelist: ["allowed@example.com"] };
    expect(evaluateEmailDelivery(" Allowed@Example.com ", settings)).toMatchObject({
      allowed: true,
      mode: "whitelist",
      normalizedEmail: "allowed@example.com",
      reason: null,
    });
    expect(evaluateEmailDelivery("blocked@example.com", settings)).toMatchObject({
      allowed: false,
      mode: "whitelist",
      normalizedEmail: "blocked@example.com",
      reason: "Recipient email is not on the admin whitelist.",
    });
  });
});
