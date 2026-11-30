"use client";

import { useState } from "react";
import { useAreas, useTasks } from "@/lib/db/hooks";
import { EmailRow } from "@/lib/db/schema";
import { acceptBriefing, catchUp } from "@/lib/integrations/catch-up";

export function MailBriefing() {
  const [provider, setProvider] = useState<"claude" | "openai">("claude");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function run() {
    if (busy) return;
    setBusy(true);
    setStatus("Checking Gmail…");
    try {
      setStatus(await catchUp(provider, key, setStatus));
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : "Catch-up failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card mail-brief">
      <h2>Catch me up</h2>
      <p>
        Review up to five new Gmail messages. Your selected AI reads short
        thread excerpts and relevant task and project names, then suggests what
        to track.
      </p>
      <div className="brief-controls">
        <label>
          AI provider{" "}
          <select
            disabled={busy}
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value as typeof provider);
              setKey("");
            }}
          >
            <option value="claude">Claude</option>
            <option value="openai">OpenAI</option>
          </select>
        </label>
        <label>
          Session API key{" "}
          <input
            type="password"
            disabled={busy}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Optional for configured owners"
            autoComplete="off"
          />
        </label>
        <button className="btn-primary" disabled={busy} onClick={run}>
          {busy ? "Checking…" : "Catch me up"}
        </button>
      </div>
      <p role="status">{status}</p>
    </section>
  );
}

export function MailSuggestion({ mail }: { mail: EmailRow }) {
  const original = mail.briefing!;
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const areas = useAreas() || [];
  const tasks = useTasks({ done: false }) || [];
  async function save() {
    if (!draft.action.trim() || busy) return;
    setBusy(true);
    try {
      await acceptBriefing(mail.id, { ...draft, action: draft.action.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mail-suggestion">
      <strong>
        {original.kind === "review"
          ? "Needs your judgment"
          : original.kind === "information"
            ? "For reference"
            : "Suggested task"}
      </strong>
      <blockquote>{original.evidence}</blockquote>
      <label>
        Next action or finding
        <input
          value={draft.action}
          maxLength={280}
          onChange={(e) => setDraft({ ...draft, action: e.target.value })}
        />
      </label>
      <div className="brief-controls">
        <label>
          Save as
          <select
            value={draft.kind === "information" ? "information" : "task"}
            onChange={(e) =>
              setDraft({
                ...draft,
                kind: e.target.value === "information" ? "information" : "task",
              })
            }
          >
            <option value="task">Task and worklog</option>
            <option value="information">Worklog only</option>
          </select>
        </label>
        <label>
          Project
          <select
            value={draft.areaId || ""}
            onChange={(e) =>
              setDraft({ ...draft, areaId: e.target.value || null })
            }
          >
            <option value="">Unassigned</option>
            {areas.map((a) => (
              <option value={a.id} key={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {draft.kind !== "information" && (
          <>
            <label>
              Existing task
              <select
                value={draft.taskId || ""}
                onChange={(e) =>
                  setDraft({ ...draft, taskId: e.target.value || null })
                }
              >
                <option value="">Create task</option>
                {tasks.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.text}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Due
              <input
                type="date"
                value={draft.due || ""}
                onChange={(e) =>
                  setDraft({ ...draft, due: e.target.value || null })
                }
              />
            </label>
          </>
        )}
        <button
          className="btn-primary"
          disabled={busy || !draft.action.trim()}
          onClick={save}
        >
          Save to LifeHub
        </button>
      </div>
      <span role="alert">{error}</span>
    </section>
  );
}
