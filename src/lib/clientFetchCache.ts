export type ClientMePayload = {
  id?: string;
  username?: string;
  role?: "PARENT" | "COACH" | "ADMIN" | "TABLE_WORKER";
  teamId?: string | null;
  team?: {
    name?: string | null;
    symbol?: string | null;
    color?: string | null;
    headCoachId?: string | null;
  } | null;
  teamLogoUrl?: string | null;
};

export type ClientLeagueSummary = {
  name: string | null;
  hasLogo: boolean;
};

export type ClientTeamItem = {
  id: string;
  name: string;
  symbol: string;
  color: string;
  address?: string | null;
  website?: string | null;
  hasLogo?: boolean;
  headCoachId?: string | null;
};

const ME_CACHE_TTL_MS = 15_000;
const LEAGUE_CACHE_TTL_MS = 60_000;
const TEAMS_CACHE_TTL_MS = 30_000;

let meCache: { value: ClientMePayload; expiresAt: number } | null = null;
let meInFlight: Promise<ClientMePayload | null> | null = null;
let meGeneration = 0;

let leagueCache: { value: ClientLeagueSummary; expiresAt: number } | null = null;
let leagueInFlight: Promise<ClientLeagueSummary | null> | null = null;
let leagueGeneration = 0;

let teamsCache: { value: ClientTeamItem[]; expiresAt: number } | null = null;
let teamsInFlight: Promise<ClientTeamItem[] | null> | null = null;
let teamsGeneration = 0;

export async function fetchMe(options?: { force?: boolean }): Promise<ClientMePayload | null> {
  const force = Boolean(options?.force);
  if (!force && meCache && Date.now() < meCache.expiresAt) {
    return meCache.value;
  }
  if (!force && meInFlight) {
    return meInFlight;
  }

  const generation = ++meGeneration;
  const request = (async () => {
    try {
      const res = await fetch("/api/me", { cache: "no-store" });
      if (!res.ok) {
        if (generation === meGeneration) meCache = null;
        return null;
      }
      const data = (await res.json().catch(() => null)) as ClientMePayload | null;
      if (!data) {
        if (generation === meGeneration) meCache = null;
        return null;
      }
      if (generation === meGeneration) {
        meCache = {
          value: data,
          expiresAt: Date.now() + ME_CACHE_TTL_MS,
        };
      }
      return data;
    } finally {
      if (generation === meGeneration) {
        meInFlight = null;
      }
    }
  })();

  meInFlight = request;
  return request;
}

export function invalidateMeCache(): void {
  meGeneration += 1;
  meCache = null;
  meInFlight = null;
}

export async function fetchLeagueSummary(options?: { force?: boolean }): Promise<ClientLeagueSummary | null> {
  const force = Boolean(options?.force);
  if (!force && leagueCache && Date.now() < leagueCache.expiresAt) {
    return leagueCache.value;
  }
  if (!force && leagueInFlight) {
    return leagueInFlight;
  }

  const generation = ++leagueGeneration;
  const request = (async () => {
    try {
      const res = await fetch("/api/league");
      if (!res.ok) {
        if (generation === leagueGeneration) leagueCache = null;
        return null;
      }
      const data = (await res.json().catch(() => null)) as { name?: string | null; hasLogo?: unknown } | null;
      if (!data) {
        if (generation === leagueGeneration) leagueCache = null;
        return null;
      }
      const summary: ClientLeagueSummary = {
        name: data.name ?? null,
        hasLogo: Boolean(data.hasLogo),
      };
      if (generation === leagueGeneration) {
        leagueCache = {
          value: summary,
          expiresAt: Date.now() + LEAGUE_CACHE_TTL_MS,
        };
      }
      return summary;
    } finally {
      if (generation === leagueGeneration) {
        leagueInFlight = null;
      }
    }
  })();

  leagueInFlight = request;
  return request;
}

export function invalidateLeagueSummaryCache(): void {
  leagueGeneration += 1;
  leagueCache = null;
  leagueInFlight = null;
}

export async function fetchTeams(options?: { force?: boolean }): Promise<ClientTeamItem[] | null> {
  const force = Boolean(options?.force);
  if (!force && teamsCache && Date.now() < teamsCache.expiresAt) {
    return teamsCache.value;
  }
  if (!force && teamsInFlight) {
    return teamsInFlight;
  }

  const generation = ++teamsGeneration;
  const request = (async () => {
    try {
      const res = await fetch("/api/teams");
      if (!res.ok) {
        if (generation === teamsGeneration) teamsCache = null;
        return null;
      }
      const data = await res.json().catch(() => null);
      if (!Array.isArray(data)) {
        if (generation === teamsGeneration) teamsCache = null;
        return null;
      }
      const list = data as ClientTeamItem[];
      if (generation === teamsGeneration) {
        teamsCache = {
          value: list,
          expiresAt: Date.now() + TEAMS_CACHE_TTL_MS,
        };
      }
      return list;
    } finally {
      if (generation === teamsGeneration) {
        teamsInFlight = null;
      }
    }
  })();

  teamsInFlight = request;
  return request;
}

export function invalidateTeamsCache(): void {
  teamsGeneration += 1;
  teamsCache = null;
  teamsInFlight = null;
}
