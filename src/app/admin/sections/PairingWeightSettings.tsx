"use client";
import { useEffect, useRef, useState } from "react";

const fields = [
  ["pairingWeightFactor", "Weight difference multiplier", 1],
  ["pairingAgeFactor", "Age difference multiplier", 1],
  ["pairingExperienceFactor", "Experience difference multiplier", 4],
  ["pairingSkillFactor", "Skill difference multiplier", 15],
] as const;
type Key = typeof fields[number][0];

export default function PairingWeightSettings() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const accepted = useRef<Record<string, number>>({});
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void fetch("/api/league").then(async res => {
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!active) return;
      accepted.current = Object.fromEntries(fields.map(([key, , fallback]) => [key, data[key] ?? fallback]));
      setDrafts(Object.fromEntries(fields.map(([key]) => [key, String(accepted.current[key])])));
      setLoaded(true);
    }).catch(() => { if (active) setMessage("Unable to load pairing weights."); });
    return () => { active = false; };
  }, []);

  function commit(key: Key, input: HTMLInputElement) {
    if (!input.value.trim()) {
      setDrafts(previous => ({ ...previous, [key]: String(accepted.current[key]) }));
      return;
    }
    if (!input.reportValidity()) return;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0 || value > 1000) return;
    queue.current = queue.current.then(async () => {
      try {
        const res = await fetch("/api/league", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
        if (!res.ok) throw new Error();
        accepted.current[key] = value;
        setMessage("");
      } catch { setMessage("Unable to save pairing weights. Edit the field again to retry."); }
    });
  }

  if (!loaded) return message ? <p role="alert">{message}</p> : <p>Loading fairness settings…</p>;
  return <div>
    <p className="admin-muted" style={{ fontSize: 15 }}>Fairness is measured by adding the absolute differences between the two wrestlers, multiplied by the weights below. Zero ignores a factor. Lower total scores are better matches.</p>
    <p className="admin-muted" style={{ fontSize: 15 }}>Score = {drafts.pairingWeightFactor} × weight difference % + {drafts.pairingAgeFactor} × age difference (years) + {drafts.pairingExperienceFactor} × experience difference (years) + {drafts.pairingSkillFactor} × skill difference.</p>
    <p className="admin-muted" style={{ fontSize: 15 }}>Displayed Δ is the total score divided by three. Positive means the first wrestler has the advantage; negative means the second wrestler has the advantage.</p>
    <div className="admin-form-grid">{fields.map(([key, label]) => <div className="admin-field" key={key}>
      <label className="admin-label" htmlFor={key}>{label}</label>
      <input id={key} type="number" min={0} max={1000} step={0.1} value={drafts[key] ?? ""} style={{ width: 140 }}
        onChange={event => setDrafts(previous => ({ ...previous, [key]: event.target.value }))}
        onBlur={event => commit(key, event.currentTarget)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </div>)}</div>
    <p className="admin-muted" style={{ fontSize: 15 }}>Changes save when you leave a field. Applies to new pairings and candidate rankings; existing bouts are not regenerated.</p>
    {message && <p role="alert">{message}</p>}
  </div>;
}
