import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Disturbance, Pattern, Quality, Session } from "./domain.js";
import "./style.css";
type Tab =
  | "inbox"
  | "capture"
  | "reflection"
  | "patterns"
  | "qualities"
  | "history"
  | "settings"
  | "help";
const questions = [
  "What happened, stated as plainly as possible?",
  "What was disturbed, triggered, resisted, or closed?",
  "What did I believe, fear, demand, or protect in that moment?",
  "Does this connect to an existing pattern, or is a new pattern emerging?",
  "What openhearted quality would be available without denying what happened?",
  "What would embody that quality now, if any action is wanted?",
];
async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const request: RequestInit = { ...options };
  if (options?.body) request.headers = { "content-type": "application/json" };
  const response = await fetch(`/api${path}`, request);
  const body = (await response.json()) as {
    ok: boolean;
    data: T;
    error?: { message: string };
  };
  if (!body.ok) throw new Error(body.error?.message ?? "Request failed");
  return body.data;
}
function App() {
  const [tab, setTab] = useState<Tab>("inbox"),
    [items, setItems] = useState<Disturbance[]>([]),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [session, setSession] = useState<Session | null>(null),
    [patterns, setPatterns] = useState<Pattern[]>([]),
    [qualities, setQualities] = useState<Quality[]>([]),
    [editing, setEditing] = useState<Disturbance | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const saveFailed = useRef(false);
  const loadLibrary = async <T,>(
    path: string,
    setter: (items: T[]) => void,
  ) => {
    const all: T[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: T[]; next_cursor: string | null } = await api(
        `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      all.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    setter(all);
  };
  const loadUnfinished = async () => {
    const all: Disturbance[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: Disturbance[]; next_cursor: string | null } =
        await api(
          `/unfinished${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
      all.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    setItems(all);
  };
  const refresh = () =>
    Promise.all([
      loadUnfinished(),
      loadLibrary<Pattern>("/patterns", setPatterns),
      loadLibrary<Quality>("/qualities", setQualities),
    ]);
  useEffect(() => {
    void refresh();
  }, []);
  const capture = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("/disturbances", {
        method: "POST",
        body: JSON.stringify({
          data: { raw_note: note },
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setNote("");
      setTab("inbox");
      await refresh();
    } catch (x) {
      setError(x instanceof Error ? x.message : "Capture failed");
    }
  };
  const start = async (id: string) => {
    try {
      await saveQueue.current;
      const started = await api<Session>(`/disturbances/${id}/start`, {
        method: "POST",
      });
      sessionRef.current = started;
      setSession(started);
      setTab("reflection");
    } catch (x) {
      setError(x instanceof Error ? x.message : "Could not start");
    }
  };
  const save = async (step: number, value: string) => {
    const current = sessionRef.current;
    if (!current) return;
    const answers = [...current.answers];
    answers[step - 1] = value;
    const patch = { answers, current_step: Math.min(6, step + 1) };
    sessionRef.current = { ...current, ...patch };
    setSession(sessionRef.current);
    saveFailed.current = false;
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(async () => {
        const saved = await api<Session>(`/sessions/${current.id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        if (sessionRef.current?.id === saved.id) {
          sessionRef.current = saved;
          setSession(saved);
        }
      })
      .catch((reason: unknown) => {
        saveFailed.current = true;
        setError(
          reason instanceof Error
            ? reason.message
            : "Reflection save failed; correct the answer and try again",
        );
      });
  };
  return (
    <>
      <header>
        <h1>Freedom Goblin</h1>
        <p>
          Capture what disturbed you. Return when you are ready. You decide what
          it means.
        </p>
      </header>
      <nav aria-label="Main">
        {(
          [
            "inbox",
            "capture",
            "reflection",
            "patterns",
            "qualities",
            "history",
            "settings",
            "help",
          ] as Tab[]
        ).map((x) => (
          <button
            key={x}
            aria-current={tab === x ? "page" : undefined}
            onClick={() => setTab(x)}
          >
            {x}
          </button>
        ))}
      </nav>
      <main>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {tab === "capture" && (
          <section>
            <h2>Rapid capture</h2>
            <form onSubmit={capture}>
              <label htmlFor="note">What is present?</label>
              <textarea
                id="note"
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button>Save to inbox</button>
            </form>
          </section>
        )}
        {tab === "inbox" && (
          <section>
            <h2>Unfinished inbox</h2>
            <p className="quiet">
              Oldest first. Snoozing changes visibility, not status.
            </p>
            {!items.length ? (
              <p>
                Your inbox is clear. Capture something whenever it serves you.
              </p>
            ) : (
              items.map((x) => (
                <article key={x.id}>
                  <h3>{x.title || x.raw_note?.slice(0, 80)}</h3>
                  <p>
                    {x.status} · {new Date(x.occurred_at).toLocaleString()}
                  </p>
                  <div className="actions">
                    <button onClick={() => setEditing(x)}>Edit details</button>
                    <button onClick={() => void start(x.id)}>
                      Begin or resume reflection
                    </button>
                  </div>
                </article>
              ))
            )}
            {editing && (
              <DisturbanceEditor
                key={editing.id}
                item={editing}
                onCancel={() => setEditing(null)}
                onSave={async (patch) => {
                  await api(`/disturbances/${editing.id}`, {
                    method: "PATCH",
                    body: JSON.stringify(patch),
                  });
                  setEditing(null);
                  await refresh();
                }}
              />
            )}
          </section>
        )}
        {tab === "reflection" && (
          <section>
            <h2>Reflection</h2>
            {!session ? (
              <p>Select a disturbance from the inbox to begin.</p>
            ) : (
              <>
                <p>
                  Step {session.current_step} of 6. Every answer is optional.
                </p>
                {questions.map((q, i) => (
                  <div
                    className={
                      session.current_step === i + 1 ? "step active" : "step"
                    }
                    key={q}
                  >
                    <label>
                      {i + 1}. {q}
                      <textarea
                        defaultValue={session.answers[i] ?? ""}
                        onBlur={(e) => void save(i + 1, e.target.value)}
                      />
                    </label>
                  </div>
                ))}
                <div className="actions">
                  <button onClick={() => setTab("inbox")}>
                    Pause and exit
                  </button>
                  <button
                    onClick={async () => {
                      await saveQueue.current;
                      if (saveFailed.current) return;
                      setSession(
                        await api(`/sessions/${session.id}/abandon`, {
                          method: "POST",
                          body: JSON.stringify({
                            idempotency_key: crypto.randomUUID(),
                          }),
                        }),
                      );
                      setSession(null);
                      sessionRef.current = null;
                      await refresh();
                      setTab("inbox");
                    }}
                  >
                    Abandon
                  </button>
                  <button
                    onClick={async () => {
                      await saveQueue.current;
                      if (saveFailed.current) return;
                      await api(`/sessions/${session.id}/complete`, {
                        method: "POST",
                        body: JSON.stringify({
                          confirmed: true,
                          idempotency_key: crypto.randomUUID(),
                        }),
                      });
                      setSession(null);
                      sessionRef.current = null;
                      await refresh();
                      setTab("history");
                    }}
                  >
                    Complete reflection
                  </button>
                </div>
              </>
            )}
          </section>
        )}
        {tab === "patterns" && (
          <Library
            title="Patterns"
            items={patterns}
            fields="Triggers, protective purpose, and notes remain yours to name."
            onAdd={async (name) => {
              await api("/patterns", {
                method: "POST",
                body: JSON.stringify({ name }),
              });
              await refresh();
            }}
          />
        )}
        {tab === "qualities" && (
          <Library
            title="Openhearted qualities"
            items={qualities}
            fields="Examples: curiosity, patience, courage, tenderness, discernment, honesty, receptivity, equanimity."
            onAdd={async (name) => {
              await api("/qualities", {
                method: "POST",
                body: JSON.stringify({ name }),
              });
              await refresh();
            }}
          />
        )}
        {tab === "history" && (
          <section>
            <h2>Session history</h2>
            <History />
          </section>
        )}
        {tab === "settings" && (
          <Settings
            onDeleted={() => {
              setItems([]);
              setPatterns([]);
              setQualities([]);
              setSession(null);
              sessionRef.current = null;
              setEditing(null);
            }}
          />
        )}
        {tab === "help" && (
          <section>
            <h2>Pause and safety</h2>
            <p>
              This tool is for private reflection, not therapy, diagnosis, or
              emergency help. Acceptance never requires tolerating danger,
              abuse, injustice, or violated boundaries. If you are in immediate
              danger, pause reflection and prioritize practical safety: contact
              local emergency services or a trusted person who can be physically
              present.
            </p>
            <p>You may stop, close, or leave any reflection at any time.</p>
          </section>
        )}
      </main>
      <footer>
        Inspired by{" "}
        <a
          href="https://blog.scottbritton.me/p/the-freedom-log-the-simple-most-transformative"
          rel="noreferrer"
        >
          Scott Britton&apos;s Freedom Log and Re-Patterning practice
        </a>
        . No endorsement claimed.
      </footer>
    </>
  );
}
function DisturbanceEditor({
  item,
  onCancel,
  onSave,
}: {
  item: Disturbance;
  onCancel: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [form, setForm] = useState(item);
  const [tagInput, setTagInput] = useState(item.context_tags.join(", "));
  const setText =
    (name: keyof Disturbance) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [name]: event.target.value || null });
  const details: Array<[keyof Disturbance, string]> = [
    ["what_happened", "What happened"],
    ["sensations", "Sensations"],
    ["emotions", "Emotions"],
    ["judgments", "Judgments"],
    ["resistance", "Resistance"],
    ["desired_outcome", "Desired outcome"],
    ["people_context", "People or context labels"],
  ];
  return (
    <section className="editor" aria-labelledby="editor-title">
      <h2 id="editor-title">Disturbance editor</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          form.context_tags = tagInput
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean);
          const names: Array<keyof Disturbance> = [
            "title",
            "raw_note",
            "intensity",
            "context_tags",
            ...details.map(([name]) => name),
          ];
          void onSave(
            Object.fromEntries(names.map((name) => [name, form[name]])),
          );
        }}
      >
        <label>
          Title
          <input value={form.title ?? ""} onChange={setText("title")} />
        </label>
        <label>
          Raw note
          <textarea
            value={form.raw_note ?? ""}
            onChange={setText("raw_note")}
          />
        </label>
        <label>
          Intensity (optional, 0–4)
          <input
            type="number"
            min="0"
            max="4"
            value={form.intensity ?? ""}
            onChange={(event) =>
              setForm({
                ...form,
                intensity: event.target.value
                  ? Number(event.target.value)
                  : null,
              })
            }
          />
        </label>
        <label>
          Context tags (comma-separated)
          <input
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
          />
        </label>
        {details.map(([name, label]) => (
          <label key={name}>
            {label}
            <textarea
              value={String(form[name] ?? "")}
              onChange={setText(name)}
            />
          </label>
        ))}
        <div className="actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button>Save details</button>
        </div>
      </form>
    </section>
  );
}

function Library({
  title,
  items,
  fields,
  onAdd,
}: {
  title: string;
  items: Array<Pattern | Quality>;
  fields: string;
  onAdd: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  return (
    <section>
      <h2>{title}</h2>
      <p>{fields}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onAdd(name).then(() => setName(""));
        }}
      >
        <label>
          Name
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button>Add</button>
      </form>
      {items.map((x) => (
        <article key={x.id}>
          <h3>{x.name}</h3>
          <p>{x.description || "No description yet."}</p>
        </article>
      ))}
    </section>
  );
}
function History() {
  const [items, setItems] = useState<Session[]>([]);
  useEffect(() => {
    void (async () => {
      const all: Session[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: Session[]; next_cursor: string | null } =
          await api(
            `/sessions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
          );
        all.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor);
      setItems(all);
    })();
  }, []);
  return items.length ? (
    <>
      {items.map((x) => (
        <article key={x.id}>
          <h3>{x.status} reflection</h3>
          <p>
            Started {new Date(x.started_at).toLocaleString()} · step{" "}
            {x.current_step}
          </p>
        </article>
      ))}
    </>
  ) : (
    <p>No reflection sessions yet.</p>
  );
}
function Settings({ onDeleted }: { onDeleted: () => void }) {
  const [confirmation, setConfirmation] = useState(""),
    [message, setMessage] = useState("");
  return (
    <section>
      <h2>Export and deletion</h2>
      <p>
        SQLite and attachments are stored locally with operating-system file
        permissions. They are not application-level encrypted. Exports leave
        application control and must be deleted separately.
      </p>
      <button
        onClick={() =>
          void api<{ path: string }>("/export", {
            method: "POST",
            body: JSON.stringify({ format: "json" }),
          }).then((x) => setMessage(`Export created at ${x.path}`))
        }
      >
        Export JSON
      </button>
      <label>
        To permanently delete all application data, type DELETE_ALL_USER_DATA
        <input
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
        />
      </label>
      <button
        className="danger"
        onClick={() =>
          void api("/delete-all", {
            method: "POST",
            body: JSON.stringify({ confirmation }),
          }).then(() => {
            onDeleted();
            setMessage("All application-managed user data was deleted.");
          })
        }
      >
        Delete all data
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
