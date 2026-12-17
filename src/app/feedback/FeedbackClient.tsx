"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import styles from "./feedback.module.css";

import AppHeader from "@/components/AppHeader";

type Message = { id: string; authorName: string; authorRole: string; teamLabel: string | null; body: string; createdAt: string };

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" }).format(new Date(value));
}

async function readResponse(response: Response) {
  if (response.redirected) throw new Error("Your session expired. Please sign in again.");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Unable to complete the request.");
  return data;
}

export default function FeedbackClient() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const data = await readResponse(await fetch("/api/feedback", { signal, cache: "no-store" }));
    if (!signal?.aborted) setMessages(data.thread?.messages ?? []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Unable to load feedback.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  async function refresh() {
    setError("");
    try { await load(); } catch (e) { setError(e instanceof Error ? e.message : "Unable to load feedback."); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await readResponse(await fetch("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }),
      }));
      setBody(""); setNotice("Comment posted.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to post comment."); }
    finally { setBusy(false); }
  }

  return <main className={styles.page}>
    <AppHeader links={[{ href: "/", label: "Home" }, { href: "/rosters", label: "Rosters" }, { href: "/meets", label: "Meets" }, { href: "/admin", label: "Admin", minRole: "ADMIN" }]} />
    <div className={styles.container}>
      <div className={styles.heading}>
        <div><h1>App feedback</h1><p>Report an issue, ask a question, or suggest an improvement.</p></div>
        <button type="button" onClick={refresh} disabled={busy || loading}>Refresh</button>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading ? <p role="status">Loading discussion…</p> : <>
        <ol className={styles.messages} aria-label="Discussion" tabIndex={0}>
          {messages.map(message => <li key={message.id} className={message.authorRole === "ADMIN" ? styles.adminMessage : styles.message}>
            <div className={styles.messageHeading}><strong>{message.authorName}{message.teamLabel ? ` · ${message.teamLabel}` : ""}{message.authorRole === "ADMIN" ? " · Admin" : ""}</strong><time dateTime={message.createdAt}>{dateLabel(message.createdAt)}</time></div>
            <p className={styles.body}>{message.body}</p>
          </li>)}
        </ol>
        <form onSubmit={submit} className={styles.form}>
          <label htmlFor="feedback-comment">Comment</label>
          <textarea id="feedback-comment" required maxLength={10000} rows={5} value={body} onChange={e => setBody(e.target.value)} disabled={busy} />
          <button disabled={busy || !body.trim()}>{busy ? "Posting…" : "Post comment"}</button>
        </form>
      </>}
    </div>
  </main>;
}
