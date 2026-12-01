"use client";
import { db, getActorId, uid, EmailRow, TaskRow } from "../db/schema";
import { enqueue } from "../db/hooks";
import { fullMailText, sourceURL } from "./mail-content";
import { localDateKey } from "../date";
import {
  ensureFreshGmailToken,
  getGmailTokens,
  syncGmailUnread,
} from "./email";
import { validateProposal, Proposal } from "./briefing";

async function excerpt(mail: EmailRow, access: string) {
  if (!mail.threadId) return mail.snippet || mail.subject;
  const url = new URL(
    "https://gmail.googleapis.com/gmail/v1/users/me/threads/" +
      encodeURIComponent(mail.threadId),
  );
  url.searchParams.set("format", "full");
  url.searchParams.set(
    "fields",
    "messages(id,snippet,payload(mimeType,body/data,parts(mimeType,body/data,parts(mimeType,body/data))))",
  );
  const r = await fetch(url, {
    headers: { Authorization: "Bearer " + access },
  });
  if (!r.ok)
    throw Error(
      "Google could not read this thread. Reconnect Gmail or try again.",
    );
  type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
  function plain(p?: Part): string {
    if (p?.mimeType === "text/plain" && p.body?.data) {
      const bytes = atob(p.body.data.replace(/-/g, "+").replace(/_/g, "/"));
      return new TextDecoder()
        .decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)))
        .slice(0, 3600);
    }
    return (p?.parts || []).map(plain).filter(Boolean).join("\n");
  }
  const messages: { id: string; snippet?: string; payload?: Part }[] =
    (await r.json()).messages || [];
  const i = messages.findIndex((m) => m.id === mail.externalId);
  if (i < 0) throw Error("Message is no longer in its original thread.");
  return (
    messages
      .slice(Math.max(0, i - 1), i + 1)
      .map(
        (m) =>
          (m.id === mail.externalId
            ? "Current message: "
            : "Earlier context: ") + (plain(m.payload) || m.snippet || ""),
      )
      .join("\n\n")
      .slice(-6500) || mail.subject
  );
}

export async function catchUp(
  provider: "claude" | "openai",
  key: string,
  progress: (s: string) => void,
) {
  const actor = getActorId();
  const sync = await syncGmailUnread();
  if (!sync || ("error" in sync && sync.error === "no-token"))
    throw Error("Connect Gmail in Email settings, then try again.");
  if ("error" in sync) throw Error(sync.error);
  const tokens = await getGmailTokens();
  const access = await ensureFreshGmailToken();
  if (!access || !tokens || actor !== getActorId())
    throw Error("Reconnect your mailbox.");
  const account = "gmail:" + (tokens.email || "primary");
  const mails = (await db().emails.where("userId").equals(actor).toArray())
    .filter(
      (m) =>
        m.accountId === account &&
        !m.processed &&
        !m.briefing &&
        (m.unread || m.starred),
    )
    .sort((a, b) => b.receivedAt - a.receivedAt);
  const batch = mails.slice(0, 5);
  const areas = (
    await db().areas.where("userId").equals(actor).limit(50).toArray()
  ).map((a) => ({ id: a.id, name: a.name.slice(0, 200) }));
  const tasks = (
    await db().tasks.where("userId").equals(actor).toArray()
  ).filter((t) => !t.done);
  for (const [index, mail] of batch.entries()) {
    if (getActorId() !== actor) throw Error("Workspace changed.");
    progress("Reading message " + (index + 1) + " of " + batch.length + "…");
    const candidates = [...tasks].sort(
      (a, b) =>
        Number(b.gmailThread === mail.threadId) -
          Number(a.gmailThread === mail.threadId) || b.updatedAt - a.updatedAt,
    );
    const context = {
      subject: mail.subject.slice(0, 500),
      from: mail.from.slice(0, 320),
      received: localDateKey(new Date(mail.receivedAt)),
      excerpt: await excerpt(mail, access),
      areas,
      tasks: candidates
        .slice(0, 30)
        .map((t) => ({ id: t.id, text: t.text.slice(0, 350) })),
    };
    const response = await fetch("/api/integrations/email/catch-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, key, context }),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Provider unavailable.");
    const proposal = validateProposal(result.proposal, context);
    await db().transaction("rw", db().emails, async () => {
      const latest = await db().emails.get(mail.id);
      if (
        actor === getActorId() &&
        latest &&
        !latest.processed &&
        !latest.briefing
      )
        await db().emails.update(mail.id, { briefing: proposal });
    });
  }
  return batch.length
    ? batch.length + " messages reviewed. Review the results below."
    : "Caught up. No new messages in the current Gmail selection.";
}

export async function acceptBriefing(id: string, proposal: Proposal) {
  const actor = getActorId(),
    store = db();
  const original = await store.emails.get(id);
  if (!original || original.userId !== actor || original.processed || !original.briefing) return;
  const body = await fullMailText(original);
  await store.transaction(
    "rw",
    [store.emails, store.tasks, store.notes, store.syncQueue, store.areas],
    async () => {
      const m = await store.emails.get(id);
      if (
        !m ||
        m.userId !== actor ||
        actor !== getActorId() ||
        m.processed ||
        !m.briefing
      )
        return;
      const old = proposal.taskId
        ? await store.tasks.get(proposal.taskId)
        : undefined;
      if (proposal.taskId && (!old || old.userId !== actor || old.done))
        throw Error("The matched task changed. Choose another task.");
      const area = proposal.areaId
        ? await store.areas.get(proposal.areaId)
        : undefined;
      if (area && area.userId !== actor) throw Error("Invalid project.");
      const now = Date.now();
      if (proposal.kind !== "information") {
        const normal = (s: string) => s.trim().toLowerCase();
        const match =
          old ||
          (await store.tasks.where("userId").equals(actor).toArray()).find(
            (t) =>
              !t.done &&
              t.areaId === area?.id &&
              normal(t.text) === normal(proposal.action),
          );
        const row: TaskRow = {
          ...match,
          id: match?.id || uid(),
          userId: actor,
          text: proposal.action,
          done: false,
          focus: match?.focus || false,
          section: match?.section || "this-week",
          createdAt: match?.createdAt || now,
          updatedAt: now,
          syncState: "pending",
          due: proposal.due || match?.due,
          areaId: area?.id || match?.areaId,
          chipLabel: area?.name || match?.chipLabel,
          chipCls: area?.cls || match?.chipCls,
          mailBody: body,
          gmailThread: m.threadId || m.externalId,
          gmailAccount: m.accountId.slice(6),
        };
        await store.tasks.put(row);
        await enqueue("tasks", row.id, "upsert", row);
      }
      const note = {
        id: uid(),
        userId: actor,
        title: proposal.action,
        body: [m.subject, proposal.evidence, body].join("\n\n"),
        sourceUrl: sourceURL(m),
        tag: area?.name || "Mail worklog",
        pinned: false,
        createdAt: now,
        updatedAt: now,
        syncState: "pending" as const,
      };
      await store.notes.add(note);
      await enqueue("notes", note.id, "upsert", note);
      await store.emails.update(id, {
        processed: true,
        briefing: proposal,
        promoted: proposal.kind === "information" ? "note" : "task",
      });
    },
  );
}
