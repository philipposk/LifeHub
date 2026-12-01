"use client";
import { useState } from "react";
import { EmailRow } from "@/lib/db/schema";
import {
  fullMailText,
  saveMail,
  sourceURL,
} from "@/lib/integrations/mail-content";
import { useToast } from "./Toast";

export function MailSaveButtons({ mail }: { mail: EmailRow }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function save(kind: "task" | "note", restore: boolean) {
    setBusy(true);
    try {
      await saveMail(mail, kind, restore);
      toast.success(
        restore
          ? "Original email restored to the " + kind
          : "Saved as a " + kind,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save this email.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {(["task", "note"] as const).map((kind) => {
        const saved = !!mail.savedRecords?.[kind];
        const restore = !saved && mail.promoted === kind && !mail.briefing;
        return (
          <button
            key={kind}
            className="tool-btn"
            disabled={busy || saved}
            onClick={() => save(kind, restore)}
          >
            {saved
              ? "Saved as " + kind
              : restore
                ? "Restore full " + kind
                : kind === "task"
                  ? "→ Task"
                  : "→ Note"}
          </button>
        );
      })}
    </>
  );
}

export function MailReader({ mail }: { mail: EmailRow }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function load() {
    if (loading || body) return;
    setLoading(true);
    setError("");
    try {
      setBody(await fullMailText(mail));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the message.");
    } finally {
      setLoading(false);
    }
  }
  if (mail.source !== "gmail") return null;
  return (
    <details
      className="mail-reader"
      onToggle={(e) => {
        if (e.currentTarget.open) void load();
      }}
    >
      <summary>Read full email</summary>
      {loading && <p role="status">Loading email…</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={load}>
            Retry
          </button>
        </p>
      )}
      {body && <div>{body}</div>}
      <a href={sourceURL(mail)} target="_blank" rel="noreferrer">
        Open original in Gmail
      </a>
    </details>
  );
}
