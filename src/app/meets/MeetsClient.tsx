"use client";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import AppHeader from "@/components/AppHeader";
import NumberInput from "@/components/NumberInput";
import { formatTeamName } from "@/lib/formatTeamName";
import { combineMeetDateAndTimeInput, formatMeetTimeInput } from "@/lib/meetDateTime";
import { meetPhaseLabel, normalizeMeetPhase, type MeetPhase } from "@/lib/meetPhase";

type Team = {
  id: string;
  name: string;
  symbol: string;
  color: string;
  address?: string | null;
  hasLogo?: boolean;
  headCoachId?: string | null;
};
type RestartDefaults = {
  name?: string;
  date?: string;
  attendanceDeadline?: string | null;
  checkinStartAt?: string | null;
  checkinDurationMinutes?: number | null;
  location?: string | null;
  homeTeamId?: string | null;
  teamIds?: string[];
  restGap?: number;
  maxMatchesPerWrestler?: number;
};
type CreateMeetResponse = Meet;

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatLocalDateTime(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function formatTimeInput(date: Date) {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function parseDateInput(dateStr: string) {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function getDefaultAttendanceDeadline(dateStr: string) {
  const meetDate = parseDateInput(dateStr);
  if (!meetDate) return "";
  const deadline = new Date(meetDate);
  const dayOfWeek = deadline.getDay();
  const daysBackToWednesday = ((dayOfWeek - 3 + 7) % 7) || 7;
  deadline.setDate(deadline.getDate() - daysBackToWednesday);
  deadline.setHours(18, 0, 0, 0);
  return formatLocalDateTime(deadline);
}

function getDefaultCheckinDateTime(dateStr: string, hours: number, minutes: number) {
  const meetDate = parseDateInput(dateStr);
  if (!meetDate) return "";
  const checkinTime = new Date(meetDate);
  checkinTime.setHours(hours, minutes, 0, 0);
  return formatTimeInput(checkinTime);
}

function getDefaultCheckinStart(dateStr: string) {
  return getDefaultCheckinDateTime(dateStr, 7, 45);
}

function formatMeetDisplayDate(dateStr: string) {
  const iso = dateStr.slice(0, 10);
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getNextSaturday(): string {
  const today = new Date();
  const dayOfWeek = today.getDay();
  let daysUntilSaturday = (6 - dayOfWeek + 7) % 7;
  if (daysUntilSaturday === 0) daysUntilSaturday = 7;
  const nextSaturday = new Date(today);
  nextSaturday.setDate(today.getDate() + daysUntilSaturday);
  return formatLocalDate(nextSaturday);
}

function buildMeetName(teamIds: string[], teams: Team[], homeTeamId?: string | null, date?: string) {
  if (teamIds.length === 0) return "";
  const byId = new Map(teams.map(team => [team.id, team]));
  const ordered: string[] = [];
  const seen = new Set<string>();
  const pushTeam = (id: string) => {
    if (seen.has(id)) return;
    const team = byId.get(id);
    if (!team) return;
    const label = (team.symbol || "").trim();
    if (!label) return;
    ordered.push(label);
    seen.add(id);
  };
  if (homeTeamId) {
    pushTeam(homeTeamId);
  }
  const rest = teamIds.filter(id => id !== homeTeamId);
  const restOrdered = rest
    .map(id => byId.get(id))
    .filter((team): team is Team => Boolean(team))
    .sort((a, b) => {
      const aLabel = formatTeamName(a).toLowerCase();
      const bLabel = formatTeamName(b).toLowerCase();
      if (aLabel < bLabel) return -1;
      if (aLabel > bLabel) return 1;
      return 0;
    });
  restOrdered.forEach(team => pushTeam(team.id));
  if (ordered.length === 0) return "";
  const base = ordered.join("-");
  if (!date) return base;
  return `${base} ${formatMeetDisplayDate(date)}`;
}

const DEFAULT_DATE = getNextSaturday();

const MIN_MATS = 1;
const MAX_MATS = 8;
const DEFAULT_NUM_MATS = 3;

type Meet = {
  id: string;
  name: string;
  date: string;
  attendanceDeadline?: string | null;
  location?: string | null;
  meetTeams: { team: Team }[];
  homeTeamId?: string | null;
  numMats?: number;
  allowSameTeamMatches?: boolean;
  girlsWrestleGirls?: boolean;
  matchesPerWrestler?: number;
  maxMatchesPerWrestler?: number;
  restGap?: number;
  status?: MeetPhase;
  updatedAt?: string;
  updatedBy?: { username?: string | null } | null;
  lastChangeAt?: string | null;
  lastChangeBy?: string | null;
  canStartEditing?: boolean;
  canDelete?: boolean;
  sendNotificationsToParents?: boolean;
};

export default function MeetsPage({
  createParam,
  defaultsParam,
}: {
  createParam?: string;
  defaultsParam?: string;
}) {
  const { data: session } = useSession();
  const [teams, setTeams] = useState<Team[]>([]);
  const [meets, setMeets] = useState<Meet[]>([]);
  const [isLoadingMeets, setIsLoadingMeets] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const [date, setDate] = useState(DEFAULT_DATE);
  const [attendanceDeadline, setAttendanceDeadline] = useState(getDefaultAttendanceDeadline(DEFAULT_DATE));
  const [attendanceDeadlineDirty, setAttendanceDeadlineDirty] = useState(false);
  const [checkinStartAt, setCheckinStartAt] = useState(getDefaultCheckinStart(DEFAULT_DATE));
  const [checkinStartDirty, setCheckinStartDirty] = useState(false);
  const [checkinDurationMinutes, setCheckinDurationMinutes] = useState(30);
  const [location, setLocation] = useState("");
  const [currentTeamId, setCurrentTeamId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [homeTeamId, setHomeTeamId] = useState<string | null>(null);
  const [numMats, setNumMats] = useState(DEFAULT_NUM_MATS);
  const [homeTeamMaxMats, setHomeTeamMaxMats] = useState(MAX_MATS);
  const [allowSameTeamMatches, setAllowSameTeamMatches] = useState(false);
  const [girlsWrestleGirls, setGirlsWrestleGirls] = useState(true);
  const [matchesPerWrestler, setMatchesPerWrestler] = useState(2);
  const [maxMatchesPerWrestler, setMaxMatchesPerWrestler] = useState(5);
  const [restGap, setRestGap] = useState(4);
  const [allCoachesHaveLockAccess, setAllCoachesHaveLockAccess] = useState(false);
  const [sendNotificationsToParents, setSendNotificationsToParents] = useState(true);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCreateNotificationModalOpen, setIsCreateNotificationModalOpen] = useState(false);
  const [creatingMeet, setCreatingMeet] = useState(false);
  const [createError, setCreateError] = useState("");
  const createPending = useRef(false);
  const createRequestId = useRef<string | null>(null);
  const [editingMeet, setEditingMeet] = useState<Meet | null>(null);
  const [deletingMeetId, setDeletingMeetId] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    id: string;
    name: string;
    date: string;
  } | null>(null);
  const router = useRouter();
  const sessionUserId = (session?.user as any)?.id as string | undefined;
  const hasCreateQuery = createParam === "1";
  const restartDefaultsParam = defaultsParam ?? null;
  const hasRestartDefaults = Boolean(restartDefaultsParam);
  const restartDefaults = useMemo<RestartDefaults | null>(() => {
    if (!restartDefaultsParam) return null;
    try {
      return JSON.parse(decodeURIComponent(restartDefaultsParam)) as RestartDefaults;
    } catch {
      return null;
    }
  }, [restartDefaultsParam]);
  const clampNumMatsValue = useCallback(
    (value: number) => Math.max(MIN_MATS, Math.min(homeTeamMaxMats, value)),
    [homeTeamMaxMats],
  );
  const handleNumMatsChange = useCallback(
    (value: number) => {
      const clamped = clampNumMatsValue(Math.round(value));
      setNumMats(clamped);
    },
    [clampNumMatsValue],
  );

  const resetFormFields = useCallback(() => {
    createRequestId.current = null;
    setCreateError("");
    setName(null);
    setDate(DEFAULT_DATE);
    setAttendanceDeadline(getDefaultAttendanceDeadline(DEFAULT_DATE));
    setAttendanceDeadlineDirty(false);
    setCheckinStartAt(getDefaultCheckinStart(DEFAULT_DATE));
    setCheckinStartDirty(false);
    setCheckinDurationMinutes(30);
    setLocation("");
    setTeamIds([]);
    setHomeTeamId(null);
    setNumMats(DEFAULT_NUM_MATS);
    setAllowSameTeamMatches(false);
    setGirlsWrestleGirls(false);
    setMatchesPerWrestler(2);
    setMaxMatchesPerWrestler(5);
    setRestGap(6);
    setAllCoachesHaveLockAccess(false);
    setSendNotificationsToParents(true);
    setEditingMeet(null);
  }, []);

  const closeCreateModal = useCallback((options?: { skipCreateQueryCleanup?: boolean }) => {
    if (createPending.current) return;
    setIsCreateModalOpen(false);
    setIsCreateNotificationModalOpen(false);
    resetFormFields();
    if (hasCreateQuery && !options?.skipCreateQueryCleanup) {
      router.replace("/meets");
    }
  }, [hasCreateQuery, router, resetFormFields]);
  const headerLinks = [
    { href: "/", label: "Home" },
    { href: "/rosters", label: "Rosters" },
    { href: "/meets", label: "Meets", minRole: "COACH" as const },
    { href: "/parent", label: "My Wrestlers" },
    { href: "/coach/my-team", label: "Team Settings", minRole: "COACH" as const },
    { href: "/admin", label: "Admin", minRole: "ADMIN" as const },
  ];

  async function load() {
    setIsLoadingMeets(true);
    const [t, m, me] = await Promise.all([
      fetch("/api/teams"),
      fetch("/api/meets"),
      fetch("/api/me"),
    ]);
    if (t.ok) {
      const tJson = await t.json().catch(() => []);
      setTeams(Array.isArray(tJson) ? tJson : []);
    } else {
      setTeams([]);
    }
    if (m.ok) {
      const mJson = await m.json().catch(() => []);
      const list = Array.isArray(mJson) ? mJson : [];
      list.sort((a, b) => {
        const dateA = a.date ? new Date(a.date).getTime() : 0;
        const dateB = b.date ? new Date(b.date).getTime() : 0;
        if (dateA !== dateB) return dateB - dateA;
        const editA = a.lastChangeAt ? new Date(a.lastChangeAt).getTime() : (a.updatedAt ? new Date(a.updatedAt).getTime() : 0);
        const editB = b.lastChangeAt ? new Date(b.lastChangeAt).getTime() : (b.updatedAt ? new Date(b.updatedAt).getTime() : 0);
        return editB - editA;
      });
      setMeets(list);
    } else {
      setMeets([]);
    }
    if (me.ok) {
      const meJson = await me.json().catch(() => ({}));
      const nextRole = meJson?.role ?? null;
      setCurrentTeamId(meJson?.teamId ?? null);
      setRole(nextRole);
    }

    setIsLoadingMeets(false);
  }

  function toggleTeam(id: string) {
    if (name === null) setCreateError("");
    setTeamIds(prev => {
      if (currentTeamId && id === currentTeamId) return prev;
      const has = prev.includes(id);
      if (has) return prev.filter(x => x !== id);
      const otherCount = prev.filter(x => x !== currentTeamId).length;
      if (otherCount >= 4) return prev;
      return [...prev, id];
    });
  }

  const isEditing = Boolean(editingMeet);
  const autoMeetName = useMemo(
    () => buildMeetName(teamIds, teams, homeTeamId ?? null, date),
    [teamIds, teams, homeTeamId, date],
  );
  const displayMeetName = name ?? editingMeet?.name ?? autoMeetName;

  useEffect(() => {
    if (attendanceDeadlineDirty) return;
    setAttendanceDeadline(getDefaultAttendanceDeadline(date));
  }, [date, attendanceDeadlineDirty]);
  useEffect(() => {
    if (checkinStartDirty) return;
    setCheckinStartAt(getDefaultCheckinStart(date));
  }, [date, checkinStartDirty]);

  async function addMeet(notifyParents: boolean, requestId: string) {
    const normalizedTeamIds = Array.from(
      new Set([
        ...(currentTeamId ? [currentTeamId] : []),
        ...(homeTeamId ? [homeTeamId] : []),
        ...teamIds,
      ]),
    );
    const res = await fetch("/api/meets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          name: displayMeetName,
          date,
          attendanceDeadline: attendanceDeadline || null,
          checkinStartAt: combineMeetDateAndTimeInput(date, checkinStartAt),
          checkinDurationMinutes,
          location,
          teamIds: normalizedTeamIds,
          homeTeamId: homeTeamId ?? currentTeamId ?? null,
          numMats,
          maxMatchesPerWrestler,
          restGap,
          autoPairings: true,
          allCoachesHaveLockAccess,
          sendNotificationsToParents: notifyParents,
        }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 409) {
        createRequestId.current = null;
        setIsCreateNotificationModalOpen(false);
      }
      const err = payload?.error ?? "Unable to create meet.";
      throw new Error(err);
    }
    return payload as CreateMeetResponse;
  }

  async function updateMeet(meetId: string) {
    const res = await fetch(`/api/meets/${meetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: displayMeetName,
        date,
        attendanceDeadline: attendanceDeadline || null,
        location,
        homeTeamId: homeTeamId ?? null,
        numMats,
        allowSameTeamMatches,
        girlsWrestleGirls,
        matchesPerWrestler,
        maxMatchesPerWrestler,
        restGap,
        sendNotificationsToParents,
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const err = payload?.error ?? "Unable to update meet.";
      throw new Error(err);
    }
    await load();
    return payload;
  }

  const handleModalSubmit = async () => {
    try {
      if (editingMeet) {
        await updateMeet(editingMeet.id);
        closeCreateModal({ skipCreateQueryCleanup: true });
      } else {
        const normalizedName = displayMeetName.trim().toLowerCase();
        if (createRequestId.current === null && meets.some(meet => meet.name.trim().toLowerCase() === normalizedName)) {
          setCreateError("An active meet already uses this name. Enter a different name for a separate session.");
          return;
        }
        setCreateError("");
        setIsCreateNotificationModalOpen(true);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const handleCreateWithNotifications = async (notifyParents: boolean) => {
    if (createPending.current) return;
    createPending.current = true;
    setCreatingMeet(true);
    setCreateError("");
    let created: CreateMeetResponse;
    try {
      setSendNotificationsToParents(notifyParents);
      const requestId = createRequestId.current ??= Array.from(
        crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0"),
      ).join("");
      created = await addMeet(notifyParents, requestId);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Unable to create meet.");
      return;
    } finally {
      createPending.current = false;
      setCreatingMeet(false);
    }
    closeCreateModal({ skipCreateQueryCleanup: true });
    if (created.id) {
      router.push(`/meets/${created.id}?edit=1`);
    } else {
      void load();
    }
  };

  const deleteMeet = async (id: string) => {
    if (!canManageMeets) return;
    setDeletingMeetId(id);
    try {
      const res = await fetch(`/api/meets/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        if (payload?.error === "Meet is locked") {
          const lockedBy = payload?.lockedByUsername ? `Locked by ${payload.lockedByUsername}.` : "Locked by another user.";
          const expiresAt = payload?.lockExpiresAt ? ` Expires ${new Date(payload.lockExpiresAt).toLocaleString()}.` : "";
          throw new Error(`${payload.error}. ${lockedBy}${expiresAt}`);
        }
        throw new Error(payload?.error ?? "Unable to delete meet.");
      }
      await load();
    } catch (err) {
      console.error(err);
      window.alert(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeletingMeetId(null);
    }
  };

  const openDeleteDialog = (meet: Meet) => {
    setDeleteDialog({ id: meet.id, name: meet.name, date: meet.date });
  };

  const confirmDeleteMeet = async () => {
    if (!deleteDialog) return;
    await deleteMeet(deleteDialog.id);
    setDeleteDialog(null);
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (hasCreateQuery) {
      setIsCreateModalOpen(true);
    }
  }, [hasCreateQuery]);

  useEffect(() => {
    if (!restartDefaults) return;
    if (typeof restartDefaults.name === "string") {
      setName(restartDefaults.name);
    }
    if (restartDefaults.date) {
      setDate(restartDefaults.date);
    }
    if (restartDefaults.attendanceDeadline !== undefined) {
      setAttendanceDeadline(restartDefaults.attendanceDeadline ?? "");
      setAttendanceDeadlineDirty(true);
    }
    if (restartDefaults.checkinStartAt !== undefined) {
      setCheckinStartAt(formatMeetTimeInput(restartDefaults.checkinStartAt));
      setCheckinStartDirty(true);
    }
    if (typeof restartDefaults.checkinDurationMinutes === "number") {
      setCheckinDurationMinutes(Math.max(1, Math.min(240, Math.round(restartDefaults.checkinDurationMinutes))));
    }
    if (restartDefaults.location !== undefined) {
      setLocation(restartDefaults.location ?? "");
    }
    if (Array.isArray(restartDefaults.teamIds) && restartDefaults.teamIds.length > 0) {
      setTeamIds(restartDefaults.teamIds);
    }
    if (restartDefaults.homeTeamId) {
      setHomeTeamId(restartDefaults.homeTeamId);
    }
    if (typeof restartDefaults.restGap === "number") {
      setRestGap(Math.max(0, Math.round(restartDefaults.restGap)));
    }
    if (typeof restartDefaults.maxMatchesPerWrestler === "number") {
      setMaxMatchesPerWrestler(
        Math.max(1, Math.min(5, Math.round(restartDefaults.maxMatchesPerWrestler))),
      );
    }
  }, [restartDefaults]);
  useEffect(() => {
    setHomeTeamId((prev) => {
      if (currentTeamId) return currentTeamId;
      if (prev && teamIds.includes(prev)) return prev;
      return teamIds[0] ?? null;
    });
  }, [teamIds, currentTeamId]);
  useEffect(() => {
    if (!currentTeamId) return;
    setTeamIds(prev => (prev.includes(currentTeamId) ? prev : [currentTeamId, ...prev]));
    if (!hasRestartDefaults) {
      setHomeTeamId(currentTeamId);
    }
  }, [currentTeamId, hasRestartDefaults]);

  const teamsBySymbol = useMemo(() => {
    const list = [...teams];
    list.sort((a, b) => {
      const aSymbol = a.symbol.trim();
      const bSymbol = b.symbol.trim();
      const aLabel = (aSymbol.length > 0 ? aSymbol : a.name).toLowerCase();
      const bLabel = (bSymbol.length > 0 ? bSymbol : b.name).toLowerCase();
      if (aLabel < bLabel) return -1;
      if (aLabel > bLabel) return 1;
      const aName = (a.name || "").toLowerCase();
      const bName = (b.name || "").toLowerCase();
      if (aName < bName) return -1;
      if (aName > bName) return 1;
      return 0;
    });
    return list;
  }, [teams]);
  const otherTeams = currentTeamId
    ? teamsBySymbol.filter(t => t.id !== currentTeamId)
    : teamsBySymbol;
  const selectedMeetTeamIds = Array.from(
    new Set([
      ...(currentTeamId ? [currentTeamId] : []),
      ...(homeTeamId ? [homeTeamId] : []),
      ...teamIds,
    ]),
  );
  const otherTeamIds = homeTeamId
    ? selectedMeetTeamIds.filter(id => id !== homeTeamId)
    : selectedMeetTeamIds;
  const canManageMeets = role === "COACH" || role === "ADMIN";
  const canCreateMeets = Boolean(
    role === "ADMIN" || (
      currentTeamId &&
      sessionUserId &&
      teams.find((team) => team.id === currentTeamId)?.headCoachId === sessionUserId
    ),
  );
  const isTableWorker = role === "TABLE_WORKER";
  const selectedTeam = teams.find(t => t.id === (homeTeamId ?? currentTeamId)) ?? null;
  const headerTeamName = selectedTeam?.name ?? "Your Team";
  const modalTitle = isEditing ? `Edit Meet: ${editingMeet?.name ?? ""}` : `Create New Home Meet For ${headerTeamName}`;
  const submitLabel = isEditing ? "Save Changes" : "Create Meet";
  const visibleMeets = useMemo(() => {
    if (role === "COACH") {
      if (!currentTeamId) return meets;
      return meets.filter(m => m.meetTeams.some(mt => mt.team.id === currentTeamId));
    }
    if (role === "TABLE_WORKER") {
      const teamFiltered = currentTeamId
        ? meets.filter(m => m.meetTeams.some(mt => mt.team.id === currentTeamId))
        : meets;
      return teamFiltered.filter(m => normalizeMeetPhase(m.status) === "PUBLISHED");
    }
    return meets;
  }, [meets, role, currentTeamId]);
  const activeMeets = useMemo(
    () => visibleMeets.filter(m => normalizeMeetPhase(m.status) !== "PUBLISHED"),
    [visibleMeets],
  );
  const publishedMeets = useMemo(
    () => visibleMeets.filter(m => normalizeMeetPhase(m.status) === "PUBLISHED"),
    [visibleMeets],
  );
  const publishedMeetGroups = useMemo(() => {
    const groups = new Map<string, Meet[]>();
    for (const meet of publishedMeets) {
      const date = new Date(meet.date).toISOString().slice(0, 10);
      const group = groups.get(date);
      if (group) group.push(meet);
      else groups.set(date, [meet]);
    }
    return Array.from(groups, ([date, meets]) => ({ date, meets }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [publishedMeets]);
  const [publishedGroupOpen, setPublishedGroupOpen] = useState<Record<string, boolean>>({});
  const setAllPublishedGroupsOpen = (open: boolean) => {
    setPublishedGroupOpen(previous => ({
      ...previous,
      ...Object.fromEntries(publishedMeetGroups.map(group => [group.date, open])),
    }));
  };

  const renderMeetList = (meetList: typeof visibleMeets, emptyText: string) => (
    <div className="meet-list">
      {meetList.map(m => {
        const coachCannotEdit =
          role === "COACH" && m.canStartEditing === false;
        const isPublishedMeet = normalizeMeetPhase(m.status) === "PUBLISHED";
        const homeTeam =
          m.homeTeamId
            ? m.meetTeams.find(mt => mt.team.id === m.homeTeamId)?.team
              ?? teams.find(team => team.id === m.homeTeamId)
            : null;
        const homeTeamLabel = homeTeam?.name ?? "";
        return (
          <div key={m.id} className="meet-item">
            <div className="meet-item-header">
              <div>
                <div className="meet-title-row">
                  {isTableWorker ? (
                    <span>{m.name}</span>
                  ) : (
                    <a href={`/meets/${m.id}`}>{m.name}</a>
                  )}
                  <span className={`badge ${normalizeMeetPhase(m.status).toLowerCase()}`}>
                    {meetPhaseLabel(m.status)}
                  </span>
                </div>
                <div className="muted">
                  {new Date(m.date).toISOString().slice(0, 10)}
                  {homeTeamLabel ? ` - ${homeTeamLabel}` : ""}
                  {m.location ? ` - ${m.location}` : ""}
                </div>
              </div>
              {(canManageMeets || isTableWorker) && (
                <div className="meet-item-actions">
                  {normalizeMeetPhase(m.status) === "PUBLISHED" && (
                    <span className="meet-action-results-wrap meet-action-results">
                      <button
                        className="nav-btn primary"
                        onClick={() => router.push(`/results/${m.id}`)}
                      >
                        Results
                      </button>
                    </span>
                  )}
                  {canManageMeets && (
                    <>
                      <button
                        className="nav-btn meet-action-view"
                        onClick={() => router.push(`/meets/${m.id}`)}
                      >
                        View
                      </button>
                      {!coachCannotEdit && !isPublishedMeet && (
                        <button
                          className="nav-btn meet-action-edit"
                          onClick={() => router.push(`/meets/${m.id}?edit=1`)}
                        >
                          Edit
                        </button>
                      )}
                      {m.canDelete && (
                        <button
                          className="nav-btn delete-btn meet-action-delete"
                          onClick={() => openDeleteDialog(m)}
                        >
                          Delete
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            {(m.lastChangeAt ?? m.updatedAt) && (
              <div className="muted" style={{ marginTop: 6 }}>
                Last edited {new Date(m.lastChangeAt ?? m.updatedAt ?? "").toLocaleString()} by{" "}
                {m.lastChangeBy ?? m.updatedBy?.username ?? "unknown"}
              </div>
            )}
          </div>
        );
      })}
      {meetList.length === 0 && (
        <div className="muted">
          {isLoadingMeets ? "Loading..." : emptyText}
        </div>
      )}
    </div>
  );

  useEffect(() => {
    if (!homeTeamId || hasRestartDefaults) return;
    if (location.trim()) return;
    const home = teams.find(t => t.id === homeTeamId);
    if (home?.address) setLocation(home.address);
  }, [homeTeamId, teams, location, hasRestartDefaults]);

  useEffect(() => {
    if (!homeTeamId) {
      if (!hasRestartDefaults) {
        setLocation("");
      }
      setHomeTeamMaxMats(MAX_MATS);
      setNumMats(DEFAULT_NUM_MATS);
      return;
    }
    let didCancel = false;
    const fetchMatDefaults = async () => {
      try {
        const res = await fetch(`/api/teams/${homeTeamId}/mat-rules`);
        if (!res.ok) return;
          const payload = await res.json().catch(() => null);
          if (didCancel) return;
          const raw = payload && typeof payload.numMats === "number" ? payload.numMats : DEFAULT_NUM_MATS;
          const clamped = Math.max(MIN_MATS, Math.min(MAX_MATS, raw));
          setHomeTeamMaxMats(clamped);
          setNumMats(clamped);
          if (!hasRestartDefaults) {
            if (typeof payload?.defaultMaxMatchesPerWrestler === "number") {
              setMaxMatchesPerWrestler(Math.max(1, Math.min(5, Math.round(payload.defaultMaxMatchesPerWrestler))));
            }
            if (typeof payload?.defaultRestGap === "number") {
              setRestGap(Math.max(0, Math.min(20, Math.round(payload.defaultRestGap))));
            }
          }
        } catch {
          // ignore
        }
      };
    void fetchMatDefaults();
    return () => {
      didCancel = true;
    };
  }, [homeTeamId, hasRestartDefaults]);

  useEffect(() => {
    if (!isCreateModalOpen) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeCreateModal();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isCreateModalOpen, closeCreateModal]);

  return (
    <main className="meets">
      <style>{`
        @import url("https://fonts.googleapis.com/css2?family=Oswald:wght@400;600;700&family=Source+Sans+3:wght@400;600;700&display=swap");
        :root {
          --bg: #eef1f4;
          --card: #ffffff;
          --ink: #1d232b;
          --muted: #5a6673;
          --brand: #0d3b66;
          --accent: #1e88e5;
          --line: #d5dbe2;
        }
        .meets {
          font-family: "Source Sans 3", Arial, sans-serif;
          color: var(--ink);
          background: var(--bg);
          min-height: 100vh;
          padding: 28px 22px 40px;
        }
        .nav {
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
          align-items: center;
        }
        .nav a {
          color: var(--ink);
          text-decoration: none;
          font-weight: 600;
          font-size: 14px;
          letter-spacing: 0.5px;
          padding: 8px 10px;
          border: 1px solid transparent;
          border-radius: 6px;
        }
        .nav-btn {
          color: var(--ink);
          background: transparent;
          border: 1px solid var(--line);
          border-radius: 6px;
          padding: 8px 10px;
          font-weight: 600;
          font-size: 14px;
          letter-spacing: 0.5px;
          cursor: pointer;
        }
        .nav a:hover,
        .nav-btn:hover {
          border-color: var(--line);
          background: #f7f9fb;
        }
        .nav-btn.primary {
          background: var(--accent);
          border-color: var(--accent);
          color: #fff;
        }
        .nav-btn.primary:hover {
          background: color-mix(in srgb, var(--accent) 85%, #000 15%);
          border-color: color-mix(in srgb, var(--accent) 85%, #000 15%);
          color: #fff;
        }
        .nav-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .team-head {
          display: inline-flex;
          align-items: center;
          gap: 8px;
        }
        .team-head.meets-team-head {
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 6px 10px;
          background: #fff;
          gap: 10px;
          width: 100%;
        }
        .team-logo {
          width: 40px;
          height: 40px;
          object-fit: contain;
          border-radius: 6px;
        }
        .color-dot {
          width: 40px;
          height: 40px;
          border-radius: 8px;
          display: inline-block;
        }
        .team-meta {
          display: flex;
          flex-direction: column;
          line-height: 1.1;
        }
        .team-symbol {
          font-weight: 700;
          font-size: 12px;
        }
        .team-name {
          font-weight: 600;
          font-size: 14px;
        }
        .team-name-muted {
          font-weight: 600;
          color: var(--muted);
        }
        .grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 18px;
          align-items: start;
        }
        .card {
          background: var(--card);
          border: 1px solid var(--line);
          border-radius: 8px;
          padding: 18px;
          box-shadow: 0 10px 24px rgba(0,0,0,0.08);
        }
        .card-header-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 10px;
        }
        .card-header-actions {
          display: inline-flex;
          gap: 8px;
          align-items: center;
        }
        .ghost-btn {
          background: #f5f5f5;
          border: 1px solid #e0e0e0;
          color: #333;
        }
        .ghost-btn:hover {
          background: #eeeeee;
        }
        .card-title {
          font-family: "Oswald", Arial, sans-serif;
          margin: 0;
          text-transform: uppercase;
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .card-title-text {
          flex: 0 1 auto;
        }
        .team-label-slot {
          flex: 1 1 auto;
          min-width: 0;
          display: flex;
        }
        .modal-logo {
          width: 40px;
          height: 40px;
          border-radius: 8px;
          object-fit: contain;
          margin-left: 10px;
          vertical-align: middle;
        }
        .modal-logo-dot {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: inline-block;
          margin-left: 10px;
          border: 2px solid #fff;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.08);
        }
        .row {
          display: flex;
          gap: 8px;
          align-items: center;
          flex-wrap: wrap;
        }
        .input,
        .select {
          border: 1px solid var(--line);
          border-radius: 6px;
          padding: 8px 10px;
          font-size: 14px;
          background: #fff;
          width: 100%;
        }
        .input-sm {
          width: 56px;
        }
        .btn {
          border: 0;
          background: var(--accent);
          color: #fff;
          font-weight: 700;
          padding: 10px 12px;
          border-radius: 6px;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          cursor: pointer;
        }
        .btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .btn-secondary {
          background: #f2f5f8;
          color: var(--ink);
          border: 1px solid var(--line);
          font-weight: 600;
        }
        .muted {
          color: var(--muted);
          font-size: 12px;
        }
        .team-box {
          border: 1px solid var(--line);
          border-radius: 8px;
          padding: 6px;
          background: #fff;
          max-height: 340px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 1px;
        }
        @media (min-height: 940px) {
          .team-box {
            max-height: 420px;
          }
        }
        @media (max-height: 720px) {
          .team-box {
            max-height: 180px;
          }
        }
        .team-option {
          display: flex;
          align-items: center;
          gap: 5px;
          padding: 1px 0;
          line-height: 1.15;
          font-size: 13px;
        }
        .meet-list {
          display: grid;
          gap: 10px;
        }
        .published-date-group + .published-date-group {
          margin-top: 24px;
        }
        .published-date-heading {
          margin: 0 0 10px;
          padding-bottom: 8px;
          border-bottom: 1px solid var(--line);
          font-size: 16px;
          cursor: pointer;
        }
        .published-date-heading h3 {
          display: inline;
          margin: 0;
          font-size: inherit;
        }
        .published-date-heading:focus-visible {
          outline: 2px solid currentColor;
          outline-offset: 3px;
        }
        .meet-item {
          border: 1px solid var(--line);
          border-radius: 8px;
          padding: 10px 12px;
          background: #fff;
        }
        .meet-item-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .meet-title-row {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .meet-status-inline {
          font-size: 13px;
          color: #5b6472;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .badge {
          font-size: 11px;
          border-radius: 999px;
          padding: 2px 8px;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          border: 1px solid var(--line);
          background: #f7f9fb;
        }
        .badge.published {
          background: #e8f4ff;
          border-color: #b5d6f2;
          color: #0d3b66;
        }
        .badge.ready_for_checkin {
          background: #e8f8ee;
          border-color: #b9dfc2;
          color: #1b5e20;
        }
        .badge.attendance {
          background: #efe8ff;
          border-color: #d3c3f3;
          color: #5a3d8f;
        }
        .badge.draft {
          background: #fff4dd;
          border-color: #f2d3a6;
          color: #845400;
        }
        .meet-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(13, 23, 66, 0.55);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          z-index: 100;
        }
        .modal {
          background: #fff;
          border-radius: 16px;
          width: min(720px, 100%);
          padding: 26px;
          box-shadow: 0 25px 70px rgba(12, 23, 64, 0.3);
          position: relative;
          max-height: min(98vh, 100vh - 16px);
          min-height: 70vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        .modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 8px;
          flex-shrink: 0;
        }
        .modal-body {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
        }
        .modal-actions {
          display: flex;
          gap: 10px;
          justify-content: space-between;
          align-items: flex-end;
          flex-wrap: wrap;
          margin-top: 16px;
          flex-shrink: 0;
        }
        .meet-create-progress {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .meet-create-error {
          color: #b42318;
          margin: 0 0 8px;
        }
        .meet-create-spinner {
          width: 16px;
          height: 16px;
          border: 2px solid var(--line);
          border-top-color: currentColor;
          border-radius: 50%;
        }
        @media (prefers-reduced-motion: no-preference) {
          .meet-create-spinner { animation: meet-create-spin 0.8s linear infinite; }
        }
        @keyframes meet-create-spin { to { transform: rotate(1turn); } }
        .delete-modal {
          width: min(520px, 100%);
          min-height: 0;
          padding: 22px;
        }
        .modal-action-buttons {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
        }
        .delete-confirm {
          background: #d32f2f;
          border-color: #c62828;
          color: #fff;
        }
        .meet-item a {
          color: var(--accent);
          text-decoration: none;
          font-weight: 700;
        }
        .delete-btn {
          background: #d32f2f;
          border: 1px solid #c62828;
          color: #fff;
        }
        .meet-action-view {
          background: #2e7d32;
          border: 1px solid #256b29;
          color: #fff;
        }
        .meet-action-view:hover {
          background: #256b29;
          border-color: #1f5d24;
        }
        .meet-action-edit {
          background: #1e88e5;
          border: 1px solid #1b78c7;
          color: #fff;
        }
        .meet-action-edit:hover {
          background: #1b78c7;
          border-color: #1769aa;
        }
        .meet-item-actions {
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .meet-item-actions .nav-btn {
          font-size: 12px;
          padding: 6px 12px;
          min-width: 90px;
          text-align: center;
        }
        .meet-item-actions .meet-action-results-wrap {
          display: inline-flex;
        }
        .meet-item-actions .meet-action-results-wrap .nav-btn {
          width: 100%;
        }
        .meet-item-actions .delete-btn {
          min-width: 100px;
        }
        @media (max-width: 980px) {
          .grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 640px) {
          .card-header-row {
            flex-direction: column;
            align-items: flex-start;
          }
          .card-header-actions {
            width: 100%;
            justify-content: flex-start;
            flex-wrap: wrap;
          }
          .meet-item-header {
            flex-direction: column;
            align-items: flex-start;
          }
          .meet-item-actions {
            width: 100%;
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
          }
          .meet-item-actions .nav-btn,
          .meet-item-actions .delete-btn {
            width: 100%;
            min-width: 0;
          }
          .meet-item-actions .meet-action-results-wrap {
            width: 100%;
          }
          .meet-action-view,
          .meet-action-results {
            grid-column: 1 / -1;
          }
        }
      `}</style>
      <AppHeader links={headerLinks} />

      <div className="grid">
        <section className="card">
          <div className="card-header-row">
            <h2 className="card-title">Active Meets</h2>
            <div className="card-header-actions">
              {canCreateMeets && (
                <button className="btn" type="button" onClick={() => setIsCreateModalOpen(true)}>
                  Create New Meet
                </button>
              )}
            </div>
          </div>
          {renderMeetList(activeMeets, "No active meets.")}
        </section>
        <section className="card">
          <div className="card-header-row">
            <h2 className="card-title">Published Meets</h2>
            {role === "ADMIN" && publishedMeetGroups.length > 0 && (
              <div className="card-header-actions">
                <button type="button" className="nav-btn" onClick={() => setAllPublishedGroupsOpen(true)}>Expand all</button>
                <button type="button" className="nav-btn" onClick={() => setAllPublishedGroupsOpen(false)}>Collapse all</button>
              </div>
            )}
          </div>
          {publishedMeetGroups.length === 0
            ? renderMeetList(publishedMeets, "No published meets.")
            : publishedMeetGroups.map((group, index) => {
              const openByDefault = index === 0 || group.meets.length < 3;
              return (
                <details key={group.date} className="published-date-group" open={publishedGroupOpen[group.date] ?? openByDefault}>
                  <summary className="published-date-heading" onClick={event => {
                    event.preventDefault();
                    setPublishedGroupOpen(previous => ({
                      ...previous,
                      [group.date]: !(previous[group.date] ?? openByDefault),
                    }));
                  }}>
                    <h3>{formatMeetDisplayDate(group.date)} ({group.meets.length} {group.meets.length === 1 ? "meet" : "meets"})</h3>
                  </summary>
                  {renderMeetList(group.meets, "No published meets.")}
                </details>
              );
            })}
        </section>
      </div>
      {isCreateModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => closeCreateModal()}>
          <div className="modal" role="document" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {modalTitle}
                {!isEditing && selectedTeam ? (
                  selectedTeam.hasLogo ? (
                    <img
                      src={`/api/teams/${selectedTeam.id}/logo/file`}
                      alt={`${headerTeamName} logo`}
                      className="modal-logo"
                    />
                  ) : (
                    <span className="modal-logo-dot" style={{ backgroundColor: selectedTeam.color || "#ddd" }} />
                  )
                ) : null}
              </h3>
            </div>
            <div className="modal-body">
              <div className="row" style={{ marginBottom: 6 }}>
                <label style={{ display: "grid", gap: 4, flex: 1, margin: 0 }}>
                  <span className="muted">Meet name</span>
                  <input className="input" value={displayMeetName} onChange={event => { setName(event.target.value); setCreateError(""); }} disabled={!canManageMeets || creatingMeet} aria-describedby={createError && !isCreateNotificationModalOpen ? "meet-create-error" : undefined} />
                </label>
              </div>
              {createError && !isCreateNotificationModalOpen && <p className="meet-create-error" id="meet-create-error" role="alert">{createError}</p>}
              <div className="row">
                <label style={{ display: "grid", gap: 4, flex: "1 1 220px", margin: 0 }}>
                  <span className="muted">Date</span>
                  <input className="input" type="date" value={date} onChange={e => { setDate(e.target.value); if (name === null) setCreateError(""); }} disabled={!canManageMeets} />
                </label>
                <label style={{ display: "grid", gap: 4, flex: "1 1 220px", margin: 0 }}>
                  <span className="muted">Meet Location (optional)</span>
                  <input className="input" placeholder="Location" value={location} onChange={e => setLocation(e.target.value)} disabled={!canManageMeets} />
                </label>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <label style={{ display: "grid", gap: 4, flex: "1 1 220px", margin: 0 }}>
                  <span className="muted">Attendance deadline</span>
                  <input
                    className="input"
                    type="datetime-local"
                    value={attendanceDeadline}
                    onChange={(e) => {
                      setAttendanceDeadline(e.target.value);
                      setAttendanceDeadlineDirty(true);
                    }}
                    disabled={!canManageMeets}
                  />
                </label>
              </div>
              {!isEditing && (
                <div className="row" style={{ marginTop: 8 }}>
                  <label style={{ display: "grid", gap: 4, flex: "1 1 220px", margin: 0 }}>
                    <span className="muted">Checkin start</span>
                    <input
                      className="input"
                      type="time"
                      value={checkinStartAt}
                      onChange={(e) => {
                        setCheckinStartAt(e.target.value);
                        setCheckinStartDirty(true);
                      }}
                      disabled={!canManageMeets}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 4, flex: "0 1 220px", margin: 0 }}>
                    <span className="muted">Checkin duration (minutes)</span>
                    <NumberInput
                      className="input"
                      min={1}
                      max={240}
                      value={checkinDurationMinutes}
                      onValueChange={(value) => setCheckinDurationMinutes(Math.max(1, Math.min(240, Math.round(value))))}
                      normalize={(value) => Math.round(value)}
                      disabled={!canManageMeets}
                    />
                  </label>
                </div>
              )}
              {isEditing && (
                <div className="row" style={{ marginTop: 8 }}>
                  <label className="row" style={{ margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={sendNotificationsToParents}
                      onChange={e => setSendNotificationsToParents(e.target.checked)}
                      disabled={!canManageMeets}
                    />
                    <span className="muted">Send parents notification emails about this meet</span>
                  </label>
                </div>
              )}
              <div className="row" style={{ marginTop: 10, alignItems: "center" }}>
                <label className="row">
                  <span className="muted">Number of mats</span>
                  <NumberInput
                    className="input input-sm"
                    min={MIN_MATS}
                    max={homeTeamMaxMats}
                    value={numMats}
                    onValueChange={handleNumMatsChange}
                    normalize={(value) => Math.round(value)}
                    disabled={!canManageMeets}
                  />
                </label>
                {!isEditing && (
                  <>
                    <label className="row" style={{ margin: 0, alignSelf: "center", marginLeft: 8 }}>
                      <input
                        type="checkbox"
                        checked={allCoachesHaveLockAccess}
                        onChange={e => setAllCoachesHaveLockAccess(e.target.checked)}
                        disabled={!canManageMeets}
                      />
                      <span className="muted">Allow other coaches to edit while the meet is in Draft phase</span>
                    </label>
                  </>
                )}
                  {isEditing && (
                    <label className="row">
                      <span className="muted">Target matches per wrestler</span>
                      <NumberInput
                        className="input input-sm"
                        min={1}
                        max={5}
                        value={matchesPerWrestler}
                        onValueChange={(value) => setMatchesPerWrestler(Math.round(value))}
                        normalize={(value) => Math.round(value)}
                        disabled={!canManageMeets}
                      />
                    </label>
                  )}
                </div>
                <div className="row" style={{ marginTop: 6, gap: 18 }}>
                  {isEditing && (
                    <>
                      <label className="row" style={{ margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={allowSameTeamMatches}
                          onChange={e => setAllowSameTeamMatches(e.target.checked)}
                          disabled={!canManageMeets}
                        />
                        <span className="muted">Find matches from same team</span>
                      </label>
                      <label className="row" style={{ margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={girlsWrestleGirls}
                          onChange={e => setGirlsWrestleGirls(e.target.checked)}
                          disabled={!canManageMeets}
                        />
                        <span className="muted">Girls wrestle girls</span>
                      </label>
                    </>
                  )}
              </div>

          <div style={{ marginTop: 8 }}>
            <div style={{ marginBottom: 6 }}><b>Select other teams</b></div>
            <div className="team-box">
                {otherTeams.map(t => (
                  <label key={t.id} className="team-option">
                    <input
                      type="checkbox"
                      checked={teamIds.includes(t.id)}
                      onChange={() => toggleTeam(t.id)}
                      disabled={!canManageMeets || isEditing}
                    />
                    <span style={{ flex: 1 }}>
                      {formatTeamName(t)}
                    </span>
                  </label>
                ))}
              </div>
                <div className="muted" style={{ marginTop: 6 }}>
                  Selected other teams: {otherTeamIds.length} (max 4)
                </div>
              </div>

            </div>
            <div className="modal-actions" style={{ justifyContent: "flex-end" }}>
              <div className="modal-action-buttons">
                <button
                  className="btn"
                  type="button"
                  onClick={handleModalSubmit}
                  disabled={!canManageMeets || otherTeamIds.length < 1 || otherTeamIds.length > 4 || displayMeetName.trim().length < 2}
                >
                  {submitLabel}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => closeCreateModal()}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {isCreateNotificationModalOpen && !isEditing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => {
          if (!createPending.current) setIsCreateNotificationModalOpen(false);
        }}>
          <div className="modal delete-modal" role="document" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Send meet notification emails?</h3>
            </div>
            <div className="modal-body">
              <p>Should parents receive notification emails for this meet after it is created and when the meet is published?</p>
              <div role="status" className="meet-create-progress">
                {creatingMeet && <><span className="meet-create-spinner" aria-hidden="true" />Creating meet…</>}
              </div>
              {createError && <p role="alert">{createError}</p>}
            </div>
            <div className="modal-actions">
              <button className="nav-btn" disabled={creatingMeet} onClick={() => setIsCreateNotificationModalOpen(false)}>
                Cancel
              </button>
              <button className="nav-btn" disabled={creatingMeet} onClick={() => { void handleCreateWithNotifications(false); }}>
                Create Without Emails
              </button>
              <button className="nav-btn primary" disabled={creatingMeet} onClick={() => { void handleCreateWithNotifications(true); }}>
                Create And Send Emails
              </button>
            </div>
          </div>
        </div>
      )}
      {deleteDialog && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDeleteDialog(null)}>
          <div className="modal delete-modal" role="document" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                Delete meet: {deleteDialog.name} (
                {formatMeetDisplayDate(deleteDialog.date)}
                )
              </h3>
            </div>
            <div className="modal-body">
              <p>Are you sure you want to delete this meet? This cannot be undone.</p>
            </div>
            <div className="modal-actions">
              <button className="nav-btn" onClick={() => setDeleteDialog(null)} disabled={Boolean(deletingMeetId)}>
                Cancel
              </button>
              <button className="nav-btn delete-confirm" onClick={confirmDeleteMeet} disabled={Boolean(deletingMeetId)}>
                Delete meet
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
