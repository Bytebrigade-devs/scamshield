"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";

type Ticket = { id: string; subject: string; status: string };
type Message = { id: string; author_type: "staff" | "customer"; body: string };

async function supportRequest(path: string, options: RequestInit = {}) {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in to use support.");
  const response = await fetch(path, {
    ...options,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? "Support is unavailable. Try again.");
  return body;
}

const fieldStyle = "block w-full rounded border border-border-control bg-surface p-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-focus";
const buttonStyle = "rounded bg-primary px-4 py-2 text-on-primary hover:bg-primary-hover disabled:bg-disabled-bg disabled:text-disabled-text";

export default function AccountSupportClient() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [ticketPage, setTicketPage] = useState(1);
  const [threadPage, setThreadPage] = useState(1);
  const [moreTickets, setMoreTickets] = useState<number | null>(null);
  const [moreMessages, setMoreMessages] = useState<number | null>(null);
  const [ticketId, setTicketId] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [ticketsReady, setTicketsReady] = useState(false);
  const [threadKey, setThreadKey] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    supportRequest(`/api/support/tickets?page=${ticketPage}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setTickets(data.tickets);
          setMoreTickets(data.nextPage);
          setTicketsReady(true);
        }
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [ticketPage, revision]);

  useEffect(() => {
    if (!ticketId) return;
    const controller = new AbortController();
    supportRequest(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages?page=${threadPage}`, {
      signal: controller.signal,
    }).then((data) => {
      if (!controller.signal.aborted) {
        setMessages(data.messages);
        setMoreMessages(data.nextPage);
        setThreadKey(`${ticketId}:${threadPage}:${revision}`);
      }
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [ticketId, threadPage, revision]);

  async function submit(event: FormEvent<HTMLFormElement>, replying: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const path = replying ? `/api/support/tickets/${encodeURIComponent(ticketId)}/messages` : "/api/support/tickets";
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const data = await supportRequest(path, { method: "POST", body: JSON.stringify(values) });
      if (!replying) {
        setTicketId(data.id);
        setThreadPage(1);
        setTicketPage(1);
      }
      form.reset();
      setStatus(replying ? "Reply sent." : "Request submitted.");
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not submit your request.");
    } finally {
      setBusy(false);
    }
  }

  const selected = tickets.find((ticket) => ticket.id === ticketId);
  return (
    <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-text">
      <h1 className="text-2xl font-bold text-text">Support</h1>
      <p className="text-text-muted">Tell us how we can help. Keep passwords, codes, vault entries, and scam message text out of your request.</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {error === "Sign in to use support." && <Link href="/login?next=%2Faccount%2Fsupport" className="text-primary underline hover:text-primary-hover">Open sign-in</Link>}
      {!ticketsReady && !error && <p role="status" className="text-text-muted">Loading requests…</p>}
      {status && <p role="status" className="text-success">{status}</p>}
      {ticketsReady && <>
      <form className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4" onSubmit={(event) => void submit(event, false)}>
        <h2 className="text-lg font-semibold text-text">New request</h2>
        <label className="block text-text">Subject<input className={fieldStyle} name="subject" required maxLength={160} /></label>
        <label className="block text-text">Category<select className={fieldStyle} name="category">
          {["General", "Billing", "Scam Feedback", "Vault Access"].map((category) => <option key={category}>{category}</option>)}
        </select></label>
        <label className="block text-text">Message<textarea className={fieldStyle} name="body" required maxLength={4000} /></label>
        <button className={buttonStyle} disabled={busy}>Submit request</button>
      </form>
      <section className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4">
        <h2 className="text-lg font-semibold text-text">Your requests</h2>
        {ticketsReady && tickets.length === 0 && <p className="text-text-muted">No requests on this page.</p>}
        <ul className="space-y-2">
          {tickets.map((ticket) => <li key={ticket.id}>
            <button type="button" className="text-left text-primary underline hover:text-primary-hover"
              onClick={() => { setError(""); setTicketId(ticket.id); setThreadPage(1); }}>
              {ticket.subject} · {ticket.status}
            </button>
          </li>)}
        </ul>
        <div className="flex gap-4">
          <button disabled={ticketPage === 1} onClick={() => setTicketPage(ticketPage - 1)}>Previous requests</button>
          <button disabled={!moreTickets} onClick={() => { if (moreTickets) setTicketPage(moreTickets); }}>Next requests</button>
        </div>
      </section>
      {ticketId && <section className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4">
        <h2 className="text-lg font-semibold text-text">{selected?.subject ?? "Conversation"}</h2>
        {threadKey === `${ticketId}:${threadPage}:${revision}` ? <>
          {messages.map((message) => <article key={message.id} className="rounded border border-border-subtle bg-background p-3">
            <strong className="text-text">{message.author_type === "staff" ? "Support" : "You"}</strong>
            <p className="whitespace-pre-wrap break-words text-text">{message.body}</p>
          </article>)}
          <div className="flex gap-4">
            <button disabled={threadPage === 1} onClick={() => setThreadPage(threadPage - 1)}>Previous messages</button>
            <button disabled={!moreMessages} onClick={() => { if (moreMessages) setThreadPage(moreMessages); }}>Next messages</button>
          </div>
        </> : !error && <p role="status" className="text-text-muted">Loading conversation…</p>}
        {selected?.status === "Resolved" ? <p className="text-text-muted">This request is resolved.</p> : (
          <form className="space-y-2" onSubmit={(event) => void submit(event, true)}>
            <label className="block text-text">Reply<textarea className={fieldStyle} name="body" required maxLength={4000} /></label>
            <button className={buttonStyle} disabled={busy}>Send reply</button>
          </form>
        )}
      </section>}
      </>}
    </main>
  );
}
