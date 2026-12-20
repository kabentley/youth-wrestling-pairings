"use client";

import { useEffect, useRef, useState } from "react";

const fields = [
  { key: "maxSkillGap", label: "Maximum skill difference" },
  { key: "maxExperienceGapYears", label: "Maximum experience difference (years)" },
] as const;
type Field = typeof fields[number]["key"];

export default function PairingDifferenceSettings() {
  const pendingSave = useRef(Promise.resolve());
  const [drafts, setDrafts] = useState<Record<Field, string>>({ maxSkillGap: "-1", maxExperienceGapYears: "-1" });
  const [loaded, setLoaded] = useState(false);

  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/league").then(async response => {
      if (!response.ok) throw new Error();
      const settings = await response.json();
      if (active) {
        setDrafts({ maxSkillGap: settings.maxSkillGap == null ? "-1" : String(settings.maxSkillGap), maxExperienceGapYears: settings.maxExperienceGapYears == null ? "-1" : String(settings.maxExperienceGapYears) });
        setLoaded(true);
      }
    }).catch(() => { if (active) setMessage("Unable to load difference limits. Reload to try again."); });
    return () => { active = false; };
  }, []);

  function save(key: Field, value: number | null) {
    // Serialize writes so a later "No limit" choice always wins over an earlier blur.
    pendingSave.current = pendingSave.current.then(async () => {
      try {
        const response = await fetch("/api/league", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
        if (!response.ok) throw new Error();
        setMessage("");
      } catch {
        setMessage("Unable to save difference limits. Change the setting again to retry.");
      }
    });
  }

  function commit(key: Field, input: HTMLInputElement) {
    if (!input.reportValidity()) return;
    const value = input.value.trim() === "" || input.value === "-1" ? null : Number(input.value);
    if (value !== null && (!Number.isFinite(value) || value < 0)) return;
    if (value === null) setDrafts(previous => ({ ...previous, [key]: "-1" }));
    save(key, value);
  }

  return <div style={{ marginBottom: 20 }}>
    <div className="admin-form-grid">
      {fields.map(({ key, label }) => <div className="admin-field" key={key}>
        <label className="admin-label" htmlFor={key}>{label}</label>
        <div style={{ position: "relative", width: 140 }}>
          <input id={key} type="number" min={-1} step={1} placeholder="No limit" value={drafts[key]} disabled={!loaded}
            aria-valuetext={drafts[key] === "-1" || drafts[key] === "" ? "No limit" : drafts[key]}
            style={{ width: "100%", color: drafts[key] === "-1" ? "transparent" : undefined }}
            onChange={event => { setDrafts(previous => ({ ...previous, [key]: event.target.value })); setMessage(""); }}
            onBlur={event => commit(key, event.currentTarget)}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          {drafts[key] === "-1" && <span aria-hidden="true" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>No limit</span>}
        </div>
      </div>)}
    </div>
    <p role="status">{message}</p>
  </div>;
}
