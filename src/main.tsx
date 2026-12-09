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
type InboxFilters = {
  status: string;
  intensity: string;
  tag: string;
  start: string;
  end: string;
  patternId: string;
  includeSnoozed: boolean;
};
const emptyFilters: InboxFilters = {
  status: "",
  intensity: "",
  tag: "",
  start: "",
  end: "",
  patternId: "",
  includeSnoozed: false,
};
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
export function App() {
  const [tab, setTab] = useState<Tab>("inbox"),
    [items, setItems] = useState<Disturbance[]>([]),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [session, setSession] = useState<Session | null>(null),
    [patterns, setPatterns] = useState<Pattern[]>([]),
    [qualities, setQualities] = useState<Quality[]>([]),
    [editing, setEditing] = useState<Disturbance | null>(null),
    [filters, setFilters] = useState<InboxFilters>(emptyFilters),
    [startingReflection, setStartingReflection] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const saveFailed = useRef(false);
  const startPending = useRef(false);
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
  const loadUnfinished = async (selected = filters) => {
    const all: Disturbance[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams();
      if (cursor) query.set("cursor", cursor);
      if (selected.status) query.set("statuses", selected.status);
      if (selected.intensity) query.set("intensity", selected.intensity);
      if (selected.tag.trim()) query.set("tag", selected.tag.trim());
      if (selected.start)
        query.set("start", new Date(selected.start).toISOString());
      if (selected.end) query.set("end", new Date(selected.end).toISOString());
      if (selected.patternId) query.set("pattern_id", selected.patternId);
      if (selected.includeSnoozed) query.set("include_snoozed", "true");
      const page: { items: Disturbance[]; next_cursor: string | null } =
        await api(`/unfinished${query.size ? `?${query.toString()}` : ""}`);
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
    if (startPending.current) return;
    startPending.current = true;
    setStartingReflection(true);
    try {
      await saveQueue.current;
      const started = await api<Session>(`/disturbances/${id}/start`, {
        method: "POST",
        body: JSON.stringify({ idempotency_key: crypto.randomUUID() }),
      });
      saveFailed.current = false;
      setError("");
      sessionRef.current = started;
      setSession(started);
      setTab("reflection");
    } catch (x) {
      setError(x instanceof Error ? x.message : "Could not start");
    } finally {
      startPending.current = false;
      setStartingReflection(false);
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
        saveFailed.current = false;
        const active = sessionRef.current;
        if (active?.id === saved.id) {
          const merged = {
            ...saved,
            answers: active.answers,
            current_step: Math.max(saved.current_step, active.current_step),
          };
          sessionRef.current = merged;
          setSession(merged);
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
            <form
              className="filters"
              onSubmit={(event) => {
                event.preventDefault();
                void loadUnfinished(filters).catch((reason: unknown) =>
                  setError(
                    reason instanceof Error
                      ? reason.message
                      : "Could not apply inbox filters",
                  ),
                );
              }}
            >
              <label>
                Status
                <select
                  value={filters.status}
                  onChange={(event) =>
                    setFilters({ ...filters, status: event.target.value })
                  }
                >
                  <option value="">Any unfinished status</option>
                  <option value="inbox">Inbox</option>
                  <option value="ready">Ready</option>
                  <option value="in_repatterning">In reflection</option>
                </select>
              </label>
              <label>
                Intensity
                <select
                  value={filters.intensity}
                  onChange={(event) =>
                    setFilters({ ...filters, intensity: event.target.value })
                  }
                >
                  <option value="">Any intensity</option>
                  {[0, 1, 2, 3, 4].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Context tag
                <input
                  value={filters.tag}
                  onChange={(event) =>
                    setFilters({ ...filters, tag: event.target.value })
                  }
                />
              </label>
              <label>
                From
                <input
                  type="datetime-local"
                  value={filters.start}
                  onChange={(event) =>
                    setFilters({ ...filters, start: event.target.value })
                  }
                />
              </label>
              <label>
                Until
                <input
                  type="datetime-local"
                  value={filters.end}
                  onChange={(event) =>
                    setFilters({ ...filters, end: event.target.value })
                  }
                />
              </label>
              <label>
                Linked pattern
                <select
                  value={filters.patternId}
                  onChange={(event) =>
                    setFilters({ ...filters, patternId: event.target.value })
                  }
                >
                  <option value="">Any pattern</option>
                  {patterns.map((pattern) => (
                    <option key={pattern.id} value={pattern.id}>
                      {pattern.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={filters.includeSnoozed}
                  onChange={(event) =>
                    setFilters({
                      ...filters,
                      includeSnoozed: event.target.checked,
                    })
                  }
                />
                Include snoozed
              </label>
              <div className="actions">
                <button>Apply filters</button>
                <button
                  type="button"
                  onClick={() => {
                    setFilters(emptyFilters);
                    void loadUnfinished(emptyFilters);
                  }}
                >
                  Clear filters
                </button>
              </div>
            </form>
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
                    <button
                      onClick={async () => {
                        const snoozed =
                          x.snoozed_until &&
                          new Date(x.snoozed_until) > new Date();
                        await api(`/disturbances/${x.id}/snooze`, {
                          method: "POST",
                          body: JSON.stringify({
                            snoozed_until: snoozed
                              ? null
                              : new Date(
                                  Date.now() + 24 * 60 * 60 * 1000,
                                ).toISOString(),
                          }),
                        });
                        await loadUnfinished();
                      }}
                    >
                      {x.snoozed_until && new Date(x.snoozed_until) > new Date()
                        ? "Unsnooze"
                        : "Snooze one day"}
                    </button>
                    <button
                      disabled={startingReflection}
                      onClick={() => void start(x.id)}
                    >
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
                  setError("");
                  try {
                    await api(`/disturbances/${editing.id}`, {
                      method: "PATCH",
                      body: JSON.stringify(patch),
                    });
                    setEditing(null);
                    await refresh();
                  } catch (reason) {
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : "Could not save disturbance details",
                    );
                  }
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
              <React.Fragment key={session.id}>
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
              </React.Fragment>
            )}
          </section>
        )}
        {tab === "patterns" && (
          <Library
            title="Patterns"
            path="patterns"
            items={patterns}
            fields="Triggers, protective purpose, and notes remain yours to name."
            onAdd={async (name) => {
              await api("/patterns", {
                method: "POST",
                body: JSON.stringify({
                  name,
                  idempotency_key: crypto.randomUUID(),
                }),
              });
              await refresh();
            }}
            onError={setError}
            onChanged={refresh}
          />
        )}
        {tab === "qualities" && (
          <Library
            title="Openhearted qualities"
            path="qualities"
            items={qualities}
            fields="Examples: curiosity, patience, courage, tenderness, discernment, honesty, receptivity, equanimity."
            onAdd={async (name) => {
              await api("/qualities", {
                method: "POST",
                body: JSON.stringify({
                  name,
                  idempotency_key: crypto.randomUUID(),
                }),
              });
              await refresh();
            }}
            onError={setError}
            onChanged={refresh}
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
  path,
  items,
  fields,
  onAdd,
  onError,
  onChanged,
}: {
  title: string;
  path: "patterns" | "qualities";
  items: Array<Pattern | Quality>;
  fields: string;
  onAdd: (name: string) => Promise<void>;
  onError: (message: string) => void;
  onChanged: () => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  return (
    <section>
      <h2>{title}</h2>
      <p>{fields}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await onAdd(name);
            setName("");
            onError("");
          } catch (error) {
            onError(
              error instanceof Error ? error.message : "Could not add item",
            );
          }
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
          {editingId === x.id ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void api(`/${path}/${x.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    name: editingName,
                    description: editingDescription || null,
                  }),
                }).then(async () => {
                  setEditingId(null);
                  await onChanged();
                });
              }}
            >
              <label>
                Name
                <input
                  required
                  value={editingName}
                  onChange={(event) => setEditingName(event.target.value)}
                />
              </label>
              <label>
                Description
                <textarea
                  value={editingDescription}
                  onChange={(event) =>
                    setEditingDescription(event.target.value)
                  }
                />
              </label>
              <div className="actions">
                <button type="button" onClick={() => setEditingId(null)}>
                  Cancel
                </button>
                <button>Save library item</button>
              </div>
            </form>
          ) : (
            <>
              <h3>{x.name}</h3>
              <p>{x.description || "No description yet."}</p>
              <div className="actions">
                <button
                  onClick={() => {
                    setEditingId(x.id);
                    setEditingName(x.name);
                    setEditingDescription(x.description ?? "");
                  }}
                >
                  Edit
                </button>
                <button
                  onClick={() =>
                    void api(`/${path}/${x.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        status: x.status === "active" ? "archived" : "active",
                      }),
                    }).then(onChanged)
                  }
                >
                  {x.status === "active" ? "Archive" : "Restore"}
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    void api(`/${path}/${x.id}`, {
                      method: "DELETE",
                    }).then(onChanged)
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
          <details>
            <summary>Read reflection</summary>
            <ol>
              {questions.map((question, index) => (
                <li key={question}>
                  <strong>{question}</strong>
                  <p>{x.answers[index] || "No answer recorded."}</p>
                </li>
              ))}
            </ol>
          </details>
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
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
