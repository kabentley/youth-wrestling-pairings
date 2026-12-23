import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchLeagueSummary,
  fetchMe,
  fetchTeams,
  invalidateLeagueSummaryCache,
  invalidateMeCache,
  invalidateTeamsCache,
} from "./clientFetchCache";

describe("clientFetchCache", () => {
  beforeEach(() => {
    invalidateMeCache();
    invalidateLeagueSummaryCache();
    invalidateTeamsCache();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("deduplicates concurrent fetchMe calls and caches within TTL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "u1", username: "coach", role: "COACH", teamId: "t1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const [first, second] = await Promise.all([fetchMe(), fetchMe()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ id: "u1", username: "coach", role: "COACH", teamId: "t1" });
    expect(second).toEqual(first);

    const cached = await fetchMe();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cached).toEqual(first);

    vi.advanceTimersByTime(15_001);
    await fetchMe();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refetches on invalidateMeCache and force: true", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "u1", username: "a" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "u1", username: "b" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "u1", username: "c" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchMe()).toEqual({ id: "u1", username: "a" });
    invalidateMeCache();
    expect(await fetchMe()).toEqual({ id: "u1", username: "b" });
    expect(await fetchMe({ force: true })).toEqual({ id: "u1", username: "c" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not cache non-OK fetchMe responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Sign in" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "u2", username: "ok" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchMe()).toBeNull();
    expect(await fetchMe()).toEqual({ id: "u2", username: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("deduplicates and caches fetchLeagueSummary", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ name: "ICWL", hasLogo: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const [a, b] = await Promise.all([fetchLeagueSummary(), fetchLeagueSummary()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ name: "ICWL", hasLogo: true });
    expect(b).toEqual(a);

    expect(await fetchLeagueSummary()).toEqual({ name: "ICWL", hasLogo: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates, caches, and invalidates fetchTeams", async () => {
    const sample = [{ id: "t1", name: "Tigers", symbol: "TG", color: "#112233" }];
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(sample), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "fail" }), { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(sample), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const [a, b] = await Promise.all([fetchTeams(), fetchTeams()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(sample);
    expect(b).toEqual(sample);

    expect(await fetchTeams()).toEqual(sample);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_001);
    expect(await fetchTeams()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    invalidateTeamsCache();
    expect(await fetchTeams()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    expect(await fetchTeams({ force: true })).toEqual(sample);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
