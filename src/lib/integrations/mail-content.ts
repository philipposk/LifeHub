"use client";
import { db, EmailRow, getActorId, uid } from "../db/schema";
import { enqueue } from "../db/hooks";
import { ensureFreshGmailToken, getGmailTokens } from "./email";

import { bodyText } from "./mail-body";

export function sourceURL(mail: EmailRow) {
  if (mail.source !== "gmail") return undefined;
  return (
    "https://mail.google.com/mail/u/?authuser=" +
    encodeURIComponent(mail.accountId.slice(6)) +
    "#all/" +
    encodeURIComponent(mail.threadId || mail.externalId)
  );
}

export async function fullMailText(mail: EmailRow) {
  if (mail.source !== "gmail")
    return [mail.from, mail.snippet].filter(Boolean).join("\n\n");
  const account = await getGmailTokens();
  if (!account || "gmail:" + (account.email || "primary") !== mail.accountId)
    throw Error(
      "Connect the Gmail account this message belongs to in Email settings.",
    );
  const access = await ensureFreshGmailToken();
  if (!access || getActorId() !== mail.userId)
    throw Error("Reconnect this Gmail account to read the message.");
  const url =
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/" +
    encodeURIComponent(mail.externalId);
  async function get(suffix: string) {
    const res = await fetch(url + suffix, {
      headers: { Authorization: "Bearer " + access },
      cache: "no-store",
    });
    if (!res.ok)
      throw Error(
        "Gmail could not load the original message. Check the connection and try again.",
      );
    return res.json();
  }
  const { payload } = await get("?format=full");
  const body = await bodyText(
    payload,
    async (id) => (await get("/attachments/" + encodeURIComponent(id))).data,
  );
  return [
    mail.from,
    new Date(mail.receivedAt).toLocaleString(),
    "",
    body ||
      "This message has no text body. Open the original email to see its attachments.",
  ].join("\n");
}

type Kind = "task" | "note";
export async function saveMail(mail: EmailRow, kind: Kind, restore: boolean) {
  const store = db();
  const actor = getActorId();
  if (mail.userId !== actor) throw Error("Workspace changed.");
  const body = await fullMailText(mail);
  const url = sourceURL(mail);
  await store.transaction(
    "rw",
    [store.emails, store.notes, store.tasks, store.syncQueue],
    async () => {
      const current = await store.emails.get(mail.id);
      if (!current || current.userId !== actor || getActorId() !== actor)
        throw Error("Workspace changed.");
      if (current.savedRecords?.[kind]) return;
      if (restore && (current.promoted !== kind || current.briefing))
        throw Error("This email has no earlier manual save to restore.");
      const now = Date.now();
      const base = {
        id: uid(),
        userId: actor,
        createdAt: now,
        updatedAt: now,
        syncState: "pending" as const,
      };
      const ambiguous =
        "Could not uniquely match the earlier item. Its contents were preserved.";
      if (restore) {
        const siblings = (
          await store.emails.where("userId").equals(actor).toArray()
        ).filter(
          (other) =>
            other.id !== mail.id &&
            other.promoted === kind &&
            other.subject === mail.subject &&
            (kind === "task" ||
              (other.from === mail.from && other.snippet === mail.snippet)),
        );
        if (siblings.length) throw Error(ambiguous);
      }
      let id: string;
      if (kind === "note") {
        const preview =
          mail.from +
          ": " +
          mail.subject +
          (mail.snippet ? " — " + mail.snippet : "");
        const matches = restore
          ? (await store.notes.where("userId").equals(actor).toArray()).filter(
              (n) =>
                n.title === (mail.subject || "Email") &&
                n.body === preview &&
                !n.sourceUrl,
            )
          : [];
        if (restore && matches.length !== 1) throw Error(ambiguous);
        const original = matches[0] ?? {
          ...base,
          title: mail.subject || "Email",
          pinned: false,
        };
        const note = {
          ...original,
          body,
          sourceUrl: url,
          updatedAt: now,
          syncState: "pending" as const,
        };
        await store.notes.put(note);
        await enqueue("notes", note.id, "upsert", note);
        id = note.id;
      } else {
        const matches = restore
          ? (await store.tasks.where("userId").equals(actor).toArray()).filter(
              (t) => t.text === mail.subject && !t.gmailThread && !t.mailBody,
            )
          : [];
        if (restore && matches.length !== 1) throw Error(ambiguous);
        const original = matches[0] ?? {
          ...base,
          text: mail.subject || "Email",
          section: "today",
          focus: false,
          done: false,
        };
        const task = {
          ...original,
          mailBody: body,
          gmailThread: url ? mail.threadId || mail.externalId : undefined,
          gmailAccount: url ? mail.accountId.slice(6) : undefined,
          updatedAt: now,
          syncState: "pending" as const,
        };
        await store.tasks.put(task);
        await enqueue("tasks", task.id, "upsert", task);
        id = task.id;
      }
      await store.emails.update(mail.id, {
        processed: true,
        promoted: kind,
        savedRecords: { ...current.savedRecords, [kind]: id },
      });
    },
  );
}
