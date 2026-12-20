"use client";

import { useState } from "react";

export type CoordinatorGrant = { userId: string; name: string };

export default function CoordinatorAccess({ meetId, coaches, grants, onChanged }: {
  meetId: string;
  coaches: { id: string; name?: string | null; username: string }[];
  grants: CoordinatorGrant[];
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function save(userId: string, granted: boolean) {
    setBusy(userId); setError(null);
    try {
      const res = await fetch(`/api/meets/${meetId}/coordinators`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, granted }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "Unable to update coordinator access.");
      await onChanged();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update coordinator access."); }
    finally { setBusy(null); }
  }
  return <section aria-label="Deputy coordinator">
    <p>You can make assistant coaches on your team coordinators for this meet.</p>
    {coaches.length === 0 && <p>No other coaches on this team.</p>}
    {coaches.map(coach => {
      const granted = grants.some(grant => grant.userId === coach.id);
      const name = coach.name ?? coach.username;
      return <div key={coach.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "10px 0", borderBottom: "1px solid #dde3eb" }}>
        <span>{name}</span>
        <button type="button" className="nav-btn secondary" aria-label={`${granted ? "Revoke" : "Grant"} coordinator access for ${name}`} disabled={busy !== null} onClick={() => void save(coach.id, !granted)}>
          {busy === coach.id ? "Saving…" : granted ? "Revoke" : "Grant"}
        </button>
      </div>;
    })}
    {error && <p role="alert">{error}</p>}
  </section>;
}
