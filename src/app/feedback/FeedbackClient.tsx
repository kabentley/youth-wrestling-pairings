"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import styles from "./feedback.module.css";

import AppHeader from "@/components/AppHeader";
import { feedbackReactionChoices, feedbackReactionLabels } from "@/lib/feedbackReactions";

type Reaction = { userId: string; name: string; emoji: string };
type Message = {
  id: string; authorId: string | null; authorName: string; authorRole: string;
  teamLabel: string | null; body: string; createdAt: string; replyToId: string | null;
  editedAt: string | null; deletedAt: string | null; reactions: Reaction[];
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" }).format(new Date(value));
}

function Icon({ name }: { name: "reply" | "edit" | "delete" | "close" | "send" | "react" }) {
  const paths = {
    reply: <path d="m9 10-5 5 5 5M4 15h10a6 6 0 0 0 0-12h-2" />,
    edit: <path d="m16 3 5 5-12 12-6 1 1-6Z M14 5l5 5" />,
    delete: <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    send: <path d="M12 20V4m-7 7 7-7 7 7" />,
    react: <><circle cx="12" cy="12" r="9" /><path d="M8 14c2 3 6 3 8 0M8 9h.01M16 9h.01" /></>,
  };
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function FeedbackDialog({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className={styles.dialog} aria-labelledby="feedback-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="feedback-dialog-title">{title}</h2>{children}
  </dialog>;
}

async function readResponse(response: Response) {
  if (response.redirected) throw new Error("Your session expired. Please sign in again.");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Unable to complete the request.");
  return data;
}

function scrollDiscussionToBottom(discussion: HTMLOListElement | null) {
  if (discussion) discussion.scrollTop = discussion.scrollHeight;
}

export default function FeedbackClient() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [viewerId, setViewerId] = useState("");
  const [viewerIsAdmin, setViewerIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [reactionDetail, setReactionDetail] = useState<string | null>(null);
  const lastTap = useRef({ id: "", at: 0 });
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const messageRefs = useRef(new Map<string, HTMLLIElement>());

  const load = useCallback(async (signal?: AbortSignal) => {
    const data = await readResponse(await fetch("/api/feedback", { signal, cache: "no-store" }));
    if (!signal?.aborted) {
      setMessages(data.thread?.messages ?? []);
      setViewerId(data.viewerId);
      setViewerIsAdmin(data.isAdmin);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Unable to load feedback.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  async function mutate(path: string, method: string, data?: unknown) {
    await readResponse(await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await mutate("/api/feedback", "POST", { body, replyToId: reply?.id });
      setBody(""); setReply(null); setNotice("Comment posted.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to post comment."); }
    finally { setBusy(false); }
  }

  async function change(message: Message, method: string, data?: unknown, suffix = "") {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await mutate(`/api/feedback/messages/${message.id}${suffix}`, method, data);
      setEditing(null); setDeleting(null); setPicker(null);
      if (method === "DELETE" && reply?.id === message.id) setReply(null);
      setNotice(suffix ? "Reaction updated." : method === "DELETE" ? "Comment deleted." : "Comment saved.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update comment."); }
    finally { setBusy(false); }
  }

  function startReply(message: Message) {
    setReply(message); setError(""); setNotice(""); commentRef.current?.focus();
  }

  function jumpTo(id: string) {
    const target = messageRefs.current.get(id);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.focus({ preventScroll: true }); setExpanded(id);
  }

  return <main className={styles.page}>
    <AppHeader links={[{ href: "/", label: "Home" }, { href: "/rosters", label: "Rosters" }, { href: "/meets", label: "Meets" }, { href: "/admin", label: "Admin", minRole: "ADMIN" }]} />
    <div className={styles.container}>
      <div className={styles.heading}><div><h1>App feedback</h1>{!loading && <p>{viewerIsAdmin
        ? "Use Reply on a coach’s message to respond privately."
        : "Only you and admins can see your feedback and replies."}</p>}</div></div>
      {error && !editing && !deleting && <p role="alert" className={styles.error}>{error}</p>}
      <span role="status" className={styles.srOnly}>{loading ? "Loading discussion…" : notice}</span>
      {!loading && <>
        <ol ref={scrollDiscussionToBottom} className={styles.messages} aria-label="Discussion" tabIndex={0}>
          {messages.filter(message => !message.deletedAt).map(message => {
            const mine = message.authorId === viewerId;
            const isAdmin = message.authorRole === "ADMIN";
            const messageStyle = isAdmin ? styles.adminMessage : styles.message;
            const original = messages.find(m => m.id === message.replyToId);
            const reactions = message.reactions;
            return <li key={message.id} ref={element => { if (element) messageRefs.current.set(message.id, element); else messageRefs.current.delete(message.id); }} tabIndex={-1}
              className={`${messageStyle} ${mine && !isAdmin ? styles.mine : ""} ${expanded === message.id ? styles.expanded : ""}`}>
              <div className={styles.messageHeading}><strong>{message.authorName}{message.teamLabel ? ` · ${message.teamLabel}` : ""}{isAdmin ? " · Admin" : ""}</strong><time dateTime={message.createdAt}>{dateLabel(message.createdAt)}{message.editedAt ? " · Edited" : ""}</time></div>
              {original && !original.deletedAt && <button type="button" className={styles.replyQuote} onClick={() => jumpTo(original.id)} aria-label={`View original comment from ${original.authorName}`}>
                <Icon name="reply" /><span><strong>{original.authorName}{original.teamLabel ? ` · ${original.teamLabel}` : ""}</strong><small>{original.body}</small></span>
              </button>}
                <div className={styles.bubble} role="button" tabIndex={0} aria-label={`Comment by ${message.authorName}; show actions`} aria-expanded={expanded === message.id}
                  onClick={() => setExpanded(expanded === message.id ? null : message.id)}
                  onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExpanded(expanded === message.id ? null : message.id); } if (event.key === "Escape") { setPicker(null); setExpanded(null); } }}
                  onDoubleClick={() => setPicker(message.id)}
                  onPointerUp={event => { if (event.pointerType !== "touch") return; const now = Date.now(); if (lastTap.current.id === message.id && now - lastTap.current.at < 400) setPicker(message.id); lastTap.current = { id: message.id, at: now }; }}>
                  <div className={styles.body}>{message.body.split(/(^>.*(?:\n>.*)*)/m).map((part, index) => part.startsWith(">") ? <blockquote className={styles.quote} key={index}>{part.replace(/^> ?/gm, "")}</blockquote> : <span key={index}>{part}</span>)}</div>
                </div>
                <div className={styles.actions} aria-label={`Actions for ${message.authorName}'s comment`}>
                  <button type="button" title="Reply / quote" aria-label="Reply" disabled={busy} onClick={() => startReply(message)}><Icon name="reply" /></button>
                  <button type="button" title="Add reaction" aria-label="Add reaction" aria-expanded={picker === message.id} disabled={busy} onClick={() => setPicker(picker === message.id ? null : message.id)}><Icon name="react" /></button>
                  {mine && <button type="button" title="Edit" aria-label="Edit comment" disabled={busy} onClick={() => { setEditing(message); setEditDraft(message.body); setError(""); }}><Icon name="edit" /></button>}
                  {(mine || viewerIsAdmin) && <button type="button" title="Delete" aria-label="Delete comment" disabled={busy} onClick={() => { setDeleting(message); setError(""); }}><Icon name="delete" /></button>}
                </div>
                {picker === message.id && <div className={styles.reactionPicker} role="group" aria-label="Choose a reaction">
                  {feedbackReactionChoices.map(emoji => { const active = reactions.some(r => r.userId === viewerId && r.emoji === emoji); return <button type="button" key={emoji} disabled={busy} title={feedbackReactionLabels[emoji]} aria-description={feedbackReactionLabels[emoji]} aria-label={`${active ? "Remove" : "Add"} ${emoji} reaction`} aria-pressed={active} onClick={() => void change(message, "POST", { emoji, active: !active }, "/reactions")}>{emoji}</button>; })}
                  <button type="button" aria-label="Close reactions" onClick={() => setPicker(null)}><Icon name="close" /></button>
                </div>}
                {reactions.length > 0 && <div className={styles.reactionBadges} aria-label="Comment reactions">{[...new Set(reactions.map(r => r.emoji))].map(emoji => {
                  const people = reactions.filter(r => r.emoji === emoji); const active = people.some(r => r.userId === viewerId); const names = people.map(r => r.name).join(", ");
                  return <button type="button" key={emoji} disabled={busy || (!active && !feedbackReactionLabels[emoji])} aria-pressed={active} title={`${feedbackReactionLabels[emoji] ?? emoji}: ${names}`} aria-description={feedbackReactionLabels[emoji]} aria-label={`${active ? "Remove" : "Add"} ${emoji} reaction; ${names}`} onClick={() => { setReactionDetail(`${message.id}:${emoji}`); void change(message, "POST", { emoji, active: !active }, "/reactions"); }}>{emoji} {people.length}</button>;
                })}</div>}
                {reactionDetail?.startsWith(`${message.id}:`) && <small className={styles.reactionNames}>{reactions.filter(r => `${message.id}:${r.emoji}` === reactionDetail).map(r => r.name).join(", ")}</small>}
            </li>;
          })}
        </ol>
        <form onSubmit={submit} className={`${styles.form} ${styles.composer}`}>
          {reply && <div className={styles.replyPreview}><Icon name="reply" /><span><strong>Replying to {reply.authorName}{reply.teamLabel ? ` · ${reply.teamLabel}` : ""}</strong><small>{reply.body}</small></span><button type="button" aria-label="Cancel reply" disabled={busy} onClick={() => setReply(null)}><Icon name="close" /></button></div>}
          <label className={styles.srOnly} htmlFor="feedback-comment">Comment</label>
          <textarea ref={commentRef} id="feedback-comment" placeholder="Add Comment" required maxLength={10000} rows={2} value={body} onChange={e => setBody(e.target.value)} disabled={busy} />
          {body.trim() && <button className={styles.send} aria-label={busy ? "Posting comment" : "Post comment"} disabled={busy} onPointerDown={event => { if (document.activeElement === commentRef.current) event.preventDefault(); }}><Icon name="send" /></button>}
        </form>
      </>}
      {editing && <FeedbackDialog title="Edit comment" busy={busy} close={() => setEditing(null)}><form onSubmit={event => { event.preventDefault(); if (editDraft.trim()) void change(editing, "PATCH", { body: editDraft }); }}>
        <label htmlFor="feedback-edit">Comment</label><textarea id="feedback-edit" autoFocus required maxLength={10000} value={editDraft} disabled={busy} onChange={event => setEditDraft(event.target.value)} />
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.dialogActions}><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button><button disabled={busy || !editDraft.trim()}>Save comment</button></div>
      </form></FeedbackDialog>}
      {deleting && <FeedbackDialog title="Delete comment?" busy={busy} close={() => setDeleting(null)}><p>The comment and its reactions will be removed. Replies will remain.</p><blockquote className={styles.quote}>{deleting.body}</blockquote>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.dialogActions}><button disabled={busy} onClick={() => setDeleting(null)}>Cancel</button><button className={styles.danger} disabled={busy} onClick={() => void change(deleting, "DELETE")}>Delete comment</button></div>
      </FeedbackDialog>}
    </div>
  </main>;
}
