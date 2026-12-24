import React, { useCallback, useEffect, useState } from "react";
import { loadAll, messageOf, send, api } from "./client.js";
import type { Part, Preferences } from "./domain.js";
import { whenToSeeATherapist } from "./reflection.js";

type OnError = (message: string) => void;

export const partLabel = (part: Pick<Part, "name">) =>
  part.name ?? "Unnamed part";

const details = [
  ["description", "How you'd describe it"],
  ["body_location", "Where you feel it"],
  ["looks_like", "How it looks or sounds"],
  ["job", "What it does for you"],
  ["fears", "What it's afraid would happen if it stopped"],
  ["wants_known", "What it wants you to know"],
  ["notes", "Notes"],
] as const;

function useParts(onError: OnError) {
  const [parts, setParts] = useState<Part[]>([]);
  const reload = useCallback(
    () =>
      loadAll<Part>("/parts")
        .then(setParts)
        .catch((reason: unknown) => onError(messageOf(reason))),
    [onError],
  );
  useEffect(() => void reload(), [reload]);
  return { parts, reload };
}

function PartForm({
  part,
  onSave,
  onCancel,
}: {
  part?: Part;
  onSave: (fields: Record<string, string | null>) => Promise<void>;
  onCancel: () => void;
}) {
  const names = ["name", ...details.map(([field]) => field)] as const;
  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void onSave(
      Object.fromEntries(
        names.map((name) => [
          name,
          String(form.get(name) ?? "").trim() || null,
        ]),
      ),
    );
  };
  return (
    <form onSubmit={save} aria-label={part ? "Edit part" : "New part"}>
      <label>
        What it likes to be called (optional)
        <input name="name" maxLength={200} defaultValue={part?.name ?? ""} />
      </label>
      {details.map(([field, label]) => (
        <label key={field}>
          {label}
          <textarea
            className="short"
            name={field}
            defaultValue={part?.[field] ?? ""}
          />
        </label>
      ))}
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button>Save part</button>
      </div>
    </form>
  );
}

/** The person's own library of parts. */
export function Parts({ onError }: { onError: OnError }) {
  const { parts, reload } = useParts(onError);
  const [editing, setEditing] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setEditing(null);
      onError("");
      await reload();
    } catch (reason) {
      onError(messageOf(reason));
    }
  };
  return (
    <section>
      <h2>Parts</h2>
      <p>
        The parts of you that you have met, in your own words. None of them is
        bad, and a part can stay unnamed.
      </p>
      {editing === "new" ? (
        <PartForm
          onCancel={() => setEditing(null)}
          onSave={(fields) =>
            run(() =>
              send("/parts", "POST", {
                ...fields,
                idempotency_key: crypto.randomUUID(),
              }),
            )
          }
        />
      ) : (
        <button onClick={() => setEditing("new")}>Add a part</button>
      )}
      {parts.map((part) => (
        <article key={part.id}>
          {editing === part.id ? (
            <PartForm
              part={part}
              onCancel={() => setEditing(null)}
              onSave={(fields) =>
                run(() => send(`/parts/${part.id}`, "PATCH", fields))
              }
            />
          ) : (
            <>
              <h3>{partLabel(part)}</h3>
              <dl>
                {details
                  .filter(([field]) => part[field])
                  .map(([field, label]) => (
                    <React.Fragment key={field}>
                      <dt>{label}</dt>
                      <dd>{part[field]}</dd>
                    </React.Fragment>
                  ))}
              </dl>
              <div className="actions">
                <button onClick={() => setEditing(part.id)}>Edit</button>
                <button
                  onClick={() =>
                    void run(() =>
                      send(`/parts/${part.id}`, "PATCH", {
                        status:
                          part.status === "active" ? "archived" : "active",
                      }),
                    )
                  }
                >
                  {part.status === "active" ? "Archive" : "Restore"}
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    void run(() => send(`/parts/${part.id}`, "DELETE"))
                  }
                >
                  Delete
                </button>
              </div>
            </>
          )}
        </article>
      ))}
    </section>
  );
}

/** Choose the part met in a reflection, or add one without leaving it. */
export function PartPicker({
  value,
  onChoose,
  onError,
}: {
  value: string | null;
  onChoose: (partId: string | null) => void;
  onError: OnError;
}) {
  const { parts, reload } = useParts(onError);
  const [adding, setAdding] = useState("");
  const add = async () => {
    try {
      const part = await send<Part>("/parts", "POST", {
        name: adding,
        idempotency_key: crypto.randomUUID(),
      });
      setAdding("");
      await reload();
      onChoose(part.id);
    } catch (reason) {
      onError(messageOf(reason));
    }
  };
  return (
    <fieldset>
      <legend>Who did you meet?</legend>
      <label>
        A part you know
        <select
          value={value ?? ""}
          onChange={(event) => onChoose(event.target.value || null)}
        >
          <option value="">Not sure yet</option>
          {parts
            .filter((part) => part.status === "active" || part.id === value)
            .map((part) => (
              <option key={part.id} value={part.id}>
                {partLabel(part)}
              </option>
            ))}
        </select>
      </label>
      <label>
        Or someone new
        <input
          value={adding}
          maxLength={200}
          placeholder="A name, or a few words for it"
          onChange={(event) => setAdding(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={!adding.trim()}
        onClick={() => void add()}
      >
        Add this part
      </button>
    </fieldset>
  );
}

/** Read once, before a first IFS reflection. Answers go nowhere. */
export function TherapistCheck({
  onContinue,
  onLeave,
}: {
  onContinue: () => void;
  onLeave: () => void;
}) {
  return (
    <section className="editor" aria-labelledby="check-title">
      <h2 id="check-title">Before you meet a part</h2>
      <p>
        If any of these is true, start with a trained therapist instead. You
        don&apos;t have to say which, and nothing here is saved.
      </p>
      <ul>
        {whenToSeeATherapist.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>
        If you are in danger right now, call your local emergency number or a
        crisis line.
      </p>
      <div className="actions">
        <button onClick={onLeave}>Not today</button>
        <button onClick={onContinue}>None of these is true, begin</button>
      </div>
    </section>
  );
}

export function ApproachPreference({ onError }: { onError: OnError }) {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  useEffect(() => {
    void api<Preferences>("/preferences")
      .then(setPreferences)
      .catch((reason: unknown) => onError(messageOf(reason)));
  }, [onError]);
  return (
    <section>
      <h2>How you like to reflect</h2>
      <label>
        Begin new reflections with
        <select
          value={preferences?.approach ?? "ask"}
          disabled={!preferences}
          onChange={(event) =>
            void send<Preferences>("/preferences", "PATCH", {
              approach: event.target.value,
            })
              .then(setPreferences)
              .catch((reason: unknown) => onError(messageOf(reason)))
          }
        >
          <option value="ask">No preference (an assistant asks first)</option>
          <option value="aware">AWARE</option>
          <option value="ifs">Meeting the part behind it (IFS)</option>
        </select>
      </label>
    </section>
  );
}
