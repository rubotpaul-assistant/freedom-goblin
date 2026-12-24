import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, loadAll, messageOf, send } from "./client.js";
import type { Disturbance, Part, Pattern, Quality, Session } from "./domain.js";
import {
  ApproachPreference,
  PartPicker,
  Parts,
  TherapistCheck,
} from "./parts-ui.js";
import { stepsFor, type StartableFramework } from "./reflection.js";
import "./style.css";
type Tab =
  | "inbox"
  | "capture"
  | "reflection"
  | "parts"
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
type SessionEdits = Partial<
  Pick<Session, "answers" | "current_step" | "part_id">
>;
const emptyFilters: InboxFilters = {
  status: "",
  intensity: "",
  tag: "",
  start: "",
  end: "",
  patternId: "",
  includeSnoozed: false,
};
function stepHeading(session: Session) {
  const total = stepsFor(session.framework).length;
  return `Step ${session.current_step} of ${total}. Every answer is optional.`;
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
    [startingReflection, setStartingReflection] = useState(false),
    [checking, setChecking] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const saveFailed = useRef(false);
  const unsaved = useRef<SessionEdits>({});
  const newPart = useRef<{ name: string; idempotency_key: string } | null>(
    null,
  );
  const startPending = useRef(false);
  const captureAttempt = useRef<{ note: string; key: string } | null>(null);
  const [capturing, setCapturing] = useState(false);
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
      loadAll<Pattern>("/patterns").then(setPatterns),
      loadAll<Quality>("/qualities").then(setQualities),
    ]);
  useEffect(() => {
    void refresh().catch((reason) => setError(messageOf(reason)));
  }, []);
  const capture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (capturing) return;
    setCapturing(true);
    setError("");
    if (!captureAttempt.current || captureAttempt.current.note !== note)
      captureAttempt.current = { note, key: crypto.randomUUID() };
    try {
      await api("/disturbances", {
        method: "POST",
        body: JSON.stringify({
          data: { raw_note: note },
          idempotency_key: captureAttempt.current.key,
        }),
      });
      captureAttempt.current = null;
      setNote("");
      setTab("inbox");
      await refresh();
    } catch (x) {
      setError(x instanceof Error ? x.message : "Capture failed");
    } finally {
      setCapturing(false);
    }
  };
  const start = async (
    id: string,
    options: {
      framework?: StartableFramework;
      parts_work_reviewed?: boolean;
    } = {},
  ) => {
    if (startPending.current) return;
    startPending.current = true;
    setStartingReflection(true);
    try {
      await saveQueue.current;
      const started = await api<Session>(`/disturbances/${id}/start`, {
        method: "POST",
        body: JSON.stringify({
          ...options,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      saveFailed.current = false;
      unsaved.current = {};
      newPart.current = null;
      setError("");
      sessionRef.current = started;
      setSession(started);
      setChecking(null);
      setTab("reflection");
    } catch (x) {
      if (x instanceof ApiError && x.field === "parts_work_reviewed")
        setChecking(id);
      else setError(x instanceof Error ? x.message : "Could not start");
    } finally {
      startPending.current = false;
      setStartingReflection(false);
    }
  };
  const amend = (changes: Partial<Session>) => {
    if (!sessionRef.current) return;
    sessionRef.current = { ...sessionRef.current, ...changes };
    setSession(sessionRef.current);
  };
  /** Creates the part being added, then chooses it for this reflection. */
  const addPending = async () => {
    const adding = newPart.current;
    if (!adding) return;
    const { id } = await send<Part>("/parts", "POST", adding);
    if (newPart.current !== adding) return;
    newPart.current = null;
    amend({ part_id: id });
    unsaved.current = { ...unsaved.current, part_id: id };
  };
  /** Sends every edit not yet saved, so one that failed goes out again. */
  const saveEdits = () => {
    saveQueue.current = saveQueue.current.then(async () => {
      const id = sessionRef.current?.id;
      let sending: SessionEdits = {};
      if (!id) return;
      try {
        await addPending();
        sending = unsaved.current;
        unsaved.current = {};
        if (!Object.keys(sending).length) return;
        const { caution } = await api<Session>(`/sessions/${id}`, {
          method: "PATCH",
          body: JSON.stringify(sending),
        });
        amend({ caution });
        saveFailed.current = false;
        setError("");
      } catch (reason) {
        unsaved.current = { ...sending, ...unsaved.current };
        saveFailed.current = true;
        setError(`Reflection edits have not been saved. ${messageOf(reason)}`);
      }
    });
  };
  const edit = (changes: SessionEdits) => {
    amend(changes);
    unsaved.current = { ...unsaved.current, ...changes };
    saveEdits();
  };
  const choosePart = (part_id: string | null) => {
    newPart.current = null;
    edit({ part_id });
  };
  const addPart = (name: string) => {
    newPart.current = { name, idempotency_key: crypto.randomUUID() };
    saveEdits();
  };
  const save = (step: number, value: string) => {
    const current = sessionRef.current;
    if (!current || (current.answers[step - 1] ?? "") === value) return;
    const answers = [...current.answers];
    answers[step - 1] = value || null;
    edit({ answers, current_step: Math.min(answers.length, step + 1) });
  };
  const navigate = async (destination: Tab) => {
    if (tab === "reflection" && session) {
      await saveQueue.current;
      if (saveFailed.current) return;
    }
    setTab(destination);
  };
  const finish = async (action: "abandon" | "complete") => {
    await saveQueue.current;
    if (!session || saveFailed.current) return;
    try {
      await api(`/sessions/${session.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({
          confirmed: action === "complete",
          idempotency_key: crypto.randomUUID(),
        }),
      });
      sessionRef.current = null;
      setSession(null);
      await refresh();
      setTab(action === "complete" ? "history" : "inbox");
    } catch (reason) {
      setError(messageOf(reason));
    }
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
            "parts",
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
            onClick={() => void navigate(x)}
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
              <button disabled={capturing}>Save to inbox</button>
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
                    void loadUnfinished(emptyFilters).catch((reason) =>
                      setError(messageOf(reason)),
                    );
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
                        try {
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
                        } catch (reason) {
                          setError(messageOf(reason));
                        }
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
                    <button
                      disabled={startingReflection}
                      onClick={() => void start(x.id, { framework: "ifs" })}
                    >
                      Meet the part behind this
                    </button>
                  </div>
                </article>
              ))
            )}
            {checking && (
              <TherapistCheck
                onLeave={() => setChecking(null)}
                onContinue={() =>
                  void start(checking, {
                    framework: "ifs",
                    parts_work_reviewed: true,
                  })
                }
              />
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
                {session.notice && <p className="notice">{session.notice}</p>}
                {session.caution && (
                  <p className="error" role="alert">
                    {session.caution}
                  </p>
                )}
                <p>{stepHeading(session)}</p>
                {stepsFor(session.framework).map((step, i) => (
                  <div
                    className={
                      session.current_step === i + 1 ? "step active" : "step"
                    }
                    key={step.name}
                  >
                    <label>
                      {i + 1}. {step.name}: {step.prompt}
                      <textarea
                        defaultValue={session.answers[i] ?? ""}
                        onBlur={(e) => void save(i + 1, e.target.value)}
                      />
                    </label>
                  </div>
                ))}
                {session.framework === "ifs" && (
                  <PartPicker
                    value={session.part_id}
                    onChoose={choosePart}
                    onAdd={addPart}
                    onError={setError}
                  />
                )}
                <div className="actions">
                  <button onClick={() => void navigate("inbox")}>
                    Pause and exit
                  </button>
                  {saveFailed.current && (
                    <>
                      <button onClick={saveEdits}>Retry save</button>
                      <button
                        onClick={() => {
                          saveFailed.current = false;
                          unsaved.current = {};
                          newPart.current = null;
                          sessionRef.current = null;
                          setSession(null);
                          setError("");
                          setTab("inbox");
                        }}
                      >
                        Leave without saving edits
                      </button>
                    </>
                  )}
                  <button onClick={() => void finish("abandon")}>
                    Abandon
                  </button>
                  <button onClick={() => void finish("complete")}>
                    Complete reflection
                  </button>
                </div>
              </React.Fragment>
            )}
          </section>
        )}
        {tab === "parts" && <Parts onError={setError} />}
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
            <History onError={setError} />
          </section>
        )}
        {tab === "settings" && <ApproachPreference onError={setError} />}
        {tab === "settings" && (
          <Settings
            onError={setError}
            onDeleted={() => {
              captureAttempt.current = null;
              setNote("");
              setFilters(emptyFilters);
              setError("");
              setItems([]);
              setPatterns([]);
              setQualities([]);
              setSession(null);
              sessionRef.current = null;
              setEditing(null);
              setChecking(null);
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
            <h3>Meeting a part</h3>
            <p>
              A disturbance can be a trailhead: follow it inward and there is
              often a part of you behind it, working hard to protect you. These
              questions are for getting to know that protector. If it is
              guarding someone young and hurt, leave them be here, and meet them
              with a trained therapist.
            </p>
            <p>
              If you feel more flooded than curious, stop. Open your eyes, name
              five things you can see, and go and find a person.
            </p>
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
        , with parts work informed by Richard Schwartz&apos;s Internal Family
        Systems. No endorsement claimed.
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
                })
                  .then(async () => {
                    setEditingId(null);
                    await onChanged();
                  })
                  .catch((reason) => onError(messageOf(reason)));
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
                    })
                      .then(onChanged)
                      .catch((reason) => onError(messageOf(reason)))
                  }
                >
                  {x.status === "active" ? "Archive" : "Restore"}
                </button>
                <button
                  className="danger"
                  onClick={() =>
                    void api(`/${path}/${x.id}`, {
                      method: "DELETE",
                    })
                      .then(onChanged)
                      .catch((reason) => onError(messageOf(reason)))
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
function History({ onError }: { onError: (message: string) => void }) {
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
    })().catch((reason) => onError(messageOf(reason)));
  }, [onError]);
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
              {stepsFor(x.framework).map((step, index) => (
                <li key={step.name}>
                  <strong>{step.name}</strong> {step.prompt}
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
function Settings({
  onDeleted,
  onError,
}: {
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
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
      <div className="actions">
        {(["json", "csv"] as const).map((format) => (
          <button
            key={format}
            onClick={async () => {
              setMessage("");
              onError("");
              try {
                const result = await api<{ path: string }>("/export", {
                  method: "POST",
                  body: JSON.stringify({ format }),
                });
                setMessage(`Export created at ${result.path}`);
              } catch (reason) {
                onError(messageOf(reason));
              }
            }}
          >
            Export {format.toUpperCase()}
          </button>
        ))}
      </div>
      <label>
        To permanently delete all application data, type DELETE_ALL_USER_DATA
        <input
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
        />
      </label>
      <button
        className="danger"
        disabled={confirmation !== "DELETE_ALL_USER_DATA"}
        onClick={() =>
          void api("/delete-all", {
            method: "POST",
            body: JSON.stringify({ confirmation }),
          })
            .then(() => {
              onDeleted();
              setConfirmation("");
              setMessage("All application-managed user data was deleted.");
            })
            .catch((reason) => onError(messageOf(reason)))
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
