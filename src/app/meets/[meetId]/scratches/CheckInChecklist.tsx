"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

import styles from "./CheckInChecklist.module.css";

const changeEvent = "meet-check-in-change";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(changeEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(changeEvent, callback);
  };
}

function readCheckedIn(raw: string | null): Set<string> {
  try {
    const ids: unknown = raw && JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function useLocalCheckIn(meetId: string, userId: string | null, teamId: string | null) {
  const key = userId && teamId ? `meet-check-in:${JSON.stringify([meetId, userId, teamId])}` : null;
  const getSnapshot = useCallback(() => {
    try {
      return key ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }, [key]);
  const stored = useSyncExternalStore(subscribe, getSnapshot, () => null);

  function setCheckedIn(wrestlerId: string, checked: boolean) {
    if (!key) return false;
    try {
      const ids = readCheckedIn(window.localStorage.getItem(key));
      if (checked) ids.add(wrestlerId);
      else ids.delete(wrestlerId);
      if (ids.size > 0) window.localStorage.setItem(key, JSON.stringify([...ids]));
      else window.localStorage.removeItem(key);
      window.dispatchEvent(new Event(changeEvent));
      return true;
    } catch {
      return false;
    }
  }

  return { checkedInIds: readCheckedIn(stored), setCheckedIn };
}

type CheckInWrestler = {
  id: string;
  first: string;
  last: string;
};

export default function CheckInChecklist({ teamName, wrestlers, checkedInIds, setCheckedIn }: {
  teamName: string;
  wrestlers: CheckInWrestler[];
  checkedInIds: ReadonlySet<string>;
  setCheckedIn: (id: string, checked: boolean) => boolean;
}) {
  const [search, setSearch] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const searchTerms = search.trim().toLocaleLowerCase().split(/[\s,]+/);
  const filtered = wrestlers.filter(({ first, last }) => {
    const name = `${last} ${first}`.toLocaleLowerCase();
    return searchTerms.every(term => name.includes(term));
  });
  const checkedCount = wrestlers.filter(({ id }) => checkedInIds.has(id)).length;
  const columnRows = Object.fromEntries([2, 3, 4, 5, 6].map(columns => [
    `--rows-${columns}`, Math.ceil(filtered.length / columns),
  ])) as CSSProperties;

  return (
    <section aria-label="Team check-in" className={styles.checklist}>
      <div className={styles.toolbar}>
        <h3>{teamName} check-in</h3>
        <span className={styles.count} role="status">{checkedCount} of {wrestlers.length} here</span>
        <input type="search" placeholder="Search wrestlers" aria-label="Search check-in wrestlers"
          value={search} onChange={event => setSearch(event.target.value)} />
        <span className={styles.storageNote}>Saved in this browser</span>
      </div>
      {saveFailed && <p role="alert">Could not save the checkmark. Check that browser storage is available and try again.</p>}
      {filtered.length === 0 ? (
        <p>{wrestlers.length === 0 ? "No wrestlers are expected for this team." : "No wrestlers match this search."}</p>
      ) : (
        <ul className={styles.roster} style={columnRows} aria-label="Check-in roster">
          {filtered.map(wrestler => (
            <li key={wrestler.id}>
              <label>
                <input type="checkbox" checked={checkedInIds.has(wrestler.id)}
                  onChange={event => setSaveFailed(!setCheckedIn(wrestler.id, event.target.checked))} />
                <span>{wrestler.last}, {wrestler.first}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
