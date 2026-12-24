import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import { DomainError, requireOffsetTimestamp } from "../src/domain.js";
import { FreedomService } from "../src/service.js";

describe("FreedomService", () => {
  let dir: string, db: Sqlite, service: FreedomService;
  const now = new Date("2026-12-08T20:00:00.000Z");
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "freedom-test-"));
    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir, () => now);
  });
  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const capture = (note = "A difficult meeting", key = "capture-1") =>
    service.createDisturbance(
      {
        raw_note: note,
        occurred_at: "2026-12-08T10:00:00-08:00",
        intensity: 3,
        context_tags: ["work"],
      },
      key,
    ).record;
  it("applies the same transitions for direct close and status updates", () => {
    const item = capture();
    service.transition(item.id, "archived");
    expect(() => service.close(item.id)).toThrowError(DomainError);
    service.transition(item.id, "inbox");
    service.close(item.id);
    service.transition(item.id, "archived");
    expect(service.close(item.id)).toMatchObject({
      status: "closed",
      archived_from: null,
    });
  });

  it("validates text fields on library edits as on creation", () => {
    const pattern = service.createLibrary("pattern", { name: "Fixture" });
    for (const patch of [
      { name: 12 },
      { name: "x".repeat(201) },
      { notes: 42 },
    ]) {
      expect(() =>
        service.updateLibrary("pattern", pattern.id, patch),
      ).toThrowError(DomainError);
    }
    expect(
      service.updateLibrary("pattern", pattern.id, {
        name: "  Reframed  ",
        notes: null,
      }),
    ).toMatchObject({ name: "Reframed", notes: null });
  });

  it("restricts an existing data directory to the owner", async () => {
    db.close();
    chmodSync(dir, 0o755);

    db = openDatabase(join(dir, "private.sqlite"));

    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });
  it("captures note-only input, validates fields, and safely replays", () => {
    const first = service.createDisturbance({ raw_note: "A moment" }, "one");
    expect(first.record.status).toBe("inbox");
    expect(
      service.createDisturbance({ raw_note: "A moment" }, "one").replayed,
    ).toBe(true);
    expect(() =>
      service.createDisturbance({ raw_note: "changed" }, "one"),
    ).toThrowError(DomainError);
    expect(() =>
      service.createDisturbance({ raw_note: "x", intensity: 5 }, "bad"),
    ).toThrow();
    expect(() =>
      service.createDisturbance(
        { raw_note: "x", occurred_at: "2026-01-01T12:00:00" },
        "bad-time",
      ),
    ).toThrow();
    expect(() =>
      service.createDisturbance({ title: " ", raw_note: " " }, "empty"),
    ).toThrow();
  });
  it("orders and filters the unfinished queue and handles snooze expiry", () => {
    const first = capture();
    const second = service.createDisturbance(
      { title: "later", occurred_at: "2026-12-08T19:00:00Z", intensity: 1 },
      "two",
    ).record;
    service.snooze(first.id, "2026-12-09T20:00:00Z");
    expect(
      service.listDisturbances({ unfinished: true }).items.map((x) => x.id),
    ).toEqual([second.id]);
    expect(
      service.listDisturbances({
        unfinished: true,
        include_snoozed: true,
        tag: "work",
        intensity: 3,
      }).items[0]?.id,
    ).toBe(first.id);
    expect(service.snooze(first.id, null).snoozed_until).toBeNull();
    expect(() => service.snooze(first.id, "2026-12-07T00:00:00Z")).toThrow();
  });
  it("returns no unfinished records when status filters do not overlap", () => {
    capture();

    expect(
      service.listDisturbances({
        unfinished: true,
        statuses: ["integrated", "closed", "archived"],
      }).items,
    ).toEqual([]);
  });
  it("persists exact nullable answers and enforces lifecycle transitions", () => {
    const item = capture();
    const draft = service.startSession(item.id);
    expect(service.startSession(item.id).id).toBe(draft.id);
    const answers = ["plain", null, "fear", null, null];
    service.updateSession(draft.id, { current_step: 3, answers });
    db.close();
    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir, () => now);
    expect(service.getSession(draft.id).answers).toEqual(answers);
    expect(() => service.transition(item.id, "archived")).toThrow();
    expect(() => service.finishSession(draft.id, "completed")).toThrow();
    expect(service.finishSession(draft.id, "completed", true).status).toBe(
      "completed",
    );
    expect(service.getDisturbance(item.id).status).toBe("integrated");
    expect(service.transition(item.id, "ready").status).toBe("ready");
    expect(service.transition(item.id, "archived").archived_from).toBe("ready");
    expect(service.transition(item.id, "ready").archived_from).toBeNull();
  });
  it("starts new reflections on the five AWARE steps", () => {
    const draft = service.startSession(capture().id);

    expect(draft.framework).toBe("aware");
    expect(draft.steps.map((step) => step.name)).toEqual([
      "Acknowledge",
      "Welcome",
      "Accept",
      "Replace",
      "Experience",
    ]);
    expect(draft.answers).toEqual([null, null, null, null, null]);
    expect(draft.current_step).toBe(1);
  });
  it("rejects answers and steps that do not fit the reflection", () => {
    const draft = service.startSession(capture().id);
    const sixAnswers = ["a", null, null, null, null, null];

    const wrongLength = () =>
      service.updateSession(draft.id, { answers: sixAnswers });
    const pastLastStep = () =>
      service.updateSession(draft.id, { current_step: 6 });

    expect(wrongLength).toThrow(DomainError);
    expect(wrongLength).toThrow("answers must hold 5 entries");
    expect(pastLastStep).toThrow("current_step must be 1 to 5");
    expect(
      service.updateSession(draft.id, { current_step: 5 }).current_step,
    ).toBe(5);
  });
  it("keeps reflections saved before AWARE on their six questions", () => {
    const item = capture();
    db.exec("ALTER TABLE sessions DROP COLUMN framework");
    const answers = ["plain", null, null, null, null, "rest"];
    const insert = db.prepare(
      "INSERT INTO sessions(id,disturbance_id,started_at,completed_at,current_step,answers,desired_action,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    );
    insert.run(
      "legacy-session",
      item.id,
      now.toISOString(),
      null,
      6,
      JSON.stringify(answers),
      null,
      "draft",
      now.toISOString(),
      now.toISOString(),
    );
    db.close();

    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir, () => now);
    const legacy = service.getSession("legacy-session");
    const updated = service.updateSession(legacy.id, {
      answers: ["plainer", null, null, null, null, "rest"],
    });

    expect(legacy.framework).toBe("legacy_six");
    expect(legacy.steps).toHaveLength(6);
    expect(legacy.steps[0]?.prompt).toBe(
      "What happened, stated as plainly as possible?",
    );
    expect(legacy.answers).toEqual(answers);
    expect(updated.answers[0]).toBe("plainer");
    expect(
      db.prepare("SELECT version FROM migrations ORDER BY version").all(),
    ).toEqual([
      { version: 1 },
      { version: 2 },
      { version: 3 },
      { version: 4 },
      { version: 5 },
      { version: 6 },
    ]);
  });
  it("preserves independently patched reflection fields", () => {
    const item = capture();
    const draft = service.startSession(item.id);
    const answers = ["plain", null, "fear", null, null];

    service.updateSession(draft.id, { answers });
    const updated = service.updateSession(draft.id, {
      desired_action: "Ask for ten quiet minutes",
    });

    expect(updated.answers).toEqual(answers);
    expect(updated.desired_action).toBe("Ask for ten quiet minutes");
  });
  it("abandons active drafts on close and supports safe repeated finish", () => {
    const item = capture();
    const draft = service.startSession(item.id);
    expect(service.close(item.id).status).toBe("closed");
    expect(service.getSession(draft.id).status).toBe("abandoned");
    expect(service.finishSession(draft.id, "abandoned").status).toBe(
      "abandoned",
    );
    expect(() => service.finishSession(draft.id, "completed", true)).toThrow();
  });
  it("scopes reflection finish retry keys to their original payload", () => {
    const first = capture();
    const firstDraft = service.startSession(first.id);
    expect(
      service.finishSession(firstDraft.id, "completed", true, "finish-key")
        .status,
    ).toBe("completed");
    expect(
      service.finishSession(firstDraft.id, "completed", true, "finish-key").id,
    ).toBe(firstDraft.id);

    const second = service.createDisturbance(
      { raw_note: "Another moment" },
      "capture-2",
    ).record;
    const secondDraft = service.startSession(second.id);
    expect(() =>
      service.finishSession(secondDraft.id, "completed", true, "finish-key"),
    ).toThrowError(DomainError);
    expect(service.getSession(secondDraft.id).status).toBe("draft");

    service.finishSession(secondDraft.id, "abandoned", false, "abandon-key");
    const third = service.createDisturbance(
      { raw_note: "A third moment" },
      "capture-3",
    ).record;
    const thirdDraft = service.startSession(third.id);
    expect(() =>
      service.finishSession(thirdDraft.id, "abandoned", false, "abandon-key"),
    ).toThrowError(DomainError);
    expect(service.getSession(thirdDraft.id).status).toBe("draft");
  });
  it("creates explicit unique relationships and deletes definitions safely", () => {
    const item = capture();
    const pattern = service.createLibrary("pattern", {
      name: "Armor",
      description: "A description",
    });
    const quality = service.createLibrary("quality", { name: "Discernment" });
    service.linkPattern(item.id, pattern.id, "noticed");
    service.linkPattern(item.id, pattern.id, "updated");
    expect(
      Number(
        (
          db
            .prepare("SELECT COUNT(*) count FROM disturbance_patterns")
            .get() as { count: number }
        ).count,
      ),
    ).toBe(1);
    const session = service.startSession(item.id);
    service.linkQuality(quality.id, { session_id: session.id });
    expect(() => service.linkQuality(quality.id, {})).toThrow();
    service.unlinkQuality(quality.id, { session_id: session.id });
    expect(() =>
      service.unlinkQuality(quality.id, { session_id: session.id }),
    ).toThrow();
    service.unlinkPattern(item.id, pattern.id);
    expect(() => service.unlinkPattern(item.id, pattern.id)).toThrow();
    service.updateLibrary("pattern", pattern.id, {
      description: null,
      status: "archived",
    });
    expect(service.listLibrary("pattern").items).toHaveLength(0);
    expect(
      (
        db
          .prepare(
            "SELECT prior_values FROM revisions WHERE entity_type='pattern'",
          )
          .get() as { prior_values: string }
      ).prior_values,
    ).not.toContain("A description");
    service.deleteLibrary("pattern", pattern.id);
    service.deleteLibrary("quality", quality.id);
    expect(service.getDisturbance(item.id).id).toBe(item.id);
  });
  it("deletes sessions with state repair and cascades disturbances", () => {
    const item = capture();
    const draft = service.startSession(item.id);
    service.deleteSession(draft.id);
    expect(service.getDisturbance(item.id).status).toBe("ready");
    const completed = service.startSession(item.id);
    service.finishSession(completed.id, "completed", true);
    service.deleteSession(completed.id);
    expect(service.getDisturbance(item.id).status).toBe("ready");
    const receipt = service.deleteDisturbance(item.id);
    expect(receipt.deleted).toBe(true);
    expect(() => service.getDisturbance(item.id)).toThrow();
  });
  it("confines attachments, validates links, and removes managed files", () => {
    const item = capture();
    expect(() =>
      service.addLinkAttachment(item.id, "bad", "file:///etc/passwd"),
    ).toThrow();
    const link = service.addLinkAttachment(
      item.id,
      "source",
      "https://example.com/a",
    );
    expect(service.deleteAttachment(link.id).deleted).toBe(true);
    const imports = join(dir, "imports");
    mkdirSync(imports);
    writeFileSync(join(imports, "note.txt"), "safe");
    const file = service.importAttachment(
      item.id,
      "file",
      join(imports, "note.txt"),
      imports,
      "text/plain",
    );
    expect(existsSync(join(dir, "attachments", file.filename!))).toBe(true);
    service.deleteAttachment(file.id);
    expect(existsSync(join(dir, "attachments", file.filename!))).toBe(false);
    expect(() =>
      service.importAttachment(
        item.id,
        "bad",
        "/etc/hosts",
        imports,
        "text/plain",
      ),
    ).toThrow();
    const outside = join(dir, "outside.txt");
    writeFileSync(outside, "outside");
    symlinkSync(outside, join(imports, "outside-link.txt"));
    expect(() =>
      service.importAttachment(
        item.id,
        "symlink",
        join(imports, "outside-link.txt"),
        imports,
        "text/plain",
      ),
    ).toThrowError(DomainError);
  });
  it("exports complete data and deletes all application-managed records", () => {
    const item = capture();
    service.createLibrary("quality", { name: "Courage" });
    const attachment = service.addManagedAttachment(
      item.id,
      "note",
      "note.txt",
      "text/plain",
      Buffer.from("private file").toString("base64"),
    );
    const json = service.exportData("json").path;
    expect(
      JSON.parse(readFileSync(join(json, "data.json"), "utf8")).schema_version,
    ).toBe(1);
    expect(existsSync(join(json, "attachments", attachment.filename!))).toBe(
      true,
    );
    const csv = service.exportData("csv").path;
    expect(existsSync(join(csv, "disturbances.csv"))).toBe(true);
    expect(existsSync(join(csv, "attachments", attachment.filename!))).toBe(
      true,
    );
    expect(() => service.deleteAllData("no")).toThrow();
    expect(service.deleteAllData("DELETE_ALL_USER_DATA").deleted).toBe(true);
    expect(service.listDisturbances().items).toHaveLength(0);
  });
  it("paginates deterministically and rejects invalid operations", () => {
    for (let i = 0; i < 3; i++)
      service.createDisturbance(
        { title: `item ${i}`, occurred_at: `2026-12-08T1${i}:00:00Z` },
        `k${i}`,
      );
    const first = service.listDisturbances({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(
      service.listDisturbances({ limit: 2, cursor: first.next_cursor! }).items,
    ).toHaveLength(1);
    expect(() => service.getDisturbance(crypto.randomUUID())).toThrow();
    expect(() => requireOffsetTimestamp("bad", "when")).toThrow();
  });
  it("patches disturbance content, records revisions, and routes status patches", () => {
    const item = capture();
    const updated = service.updateDisturbance(item.id, {
      title: "Named",
      raw_note: null,
      occurred_at: "2026-12-08T12:00:00-08:00",
      intensity: null,
      context_tags: ["home"],
      what_happened: "facts",
      sensations: "warm",
      emotions: "sad",
      judgments: "unfair",
      resistance: "no",
      desired_outcome: "clarity",
      people_context: "family",
    });
    expect(updated.title).toBe("Named");
    expect(updated.occurred_at).toBe("2026-12-08T20:00:00.000Z");
    expect(service.updateDisturbance(item.id, { status: "ready" }).status).toBe(
      "ready",
    );
    expect(service.updateDisturbance(item.id, { status: "ready" }).status).toBe(
      "ready",
    );
    expect(() =>
      service.updateDisturbance(item.id, { title: null, raw_note: null }),
    ).toThrow();
    expect(() =>
      service.updateDisturbance(item.id, { unknown: true }),
    ).toThrow();
    expect(
      Number(
        (
          db.prepare("SELECT COUNT(*) count FROM revisions").get() as {
            count: number;
          }
        ).count,
      ),
    ).toBe(1);
  });
  it("covers valid and invalid transition branches", () => {
    const inbox = capture();
    expect(service.transition(inbox.id, "inbox").status).toBe("inbox");
    expect(() => service.transition(inbox.id, "integrated")).toThrow();
    expect(service.transition(inbox.id, "closed").status).toBe("closed");
    expect(service.transition(inbox.id, "archived").status).toBe("archived");
    expect(service.transition(inbox.id, "closed").status).toBe("closed");
    const active = service.startSession(
      service.transition(inbox.id, "ready").id,
    );
    expect(active.status).toBe("draft");
    expect(() => service.startSession(inbox.id)).not.toThrow();
    expect(() =>
      service.updateSession(active.id, { current_step: 0 }),
    ).toThrow();
    expect(
      service.updateDisturbance(inbox.id, { status: "closed" }).status,
    ).toBe("closed");
    expect(service.getSession(active.id).status).toBe("abandoned");
    expect(() =>
      service.updateSession(active.id, { current_step: 2 }),
    ).toThrow();
    expect(() => service.getSession(crypto.randomUUID())).toThrow();
  });
  it("lists sessions through each filter and links quality to patterns", () => {
    const item = capture();
    const pattern = service.createLibrary("pattern", {
      name: "A",
      common_triggers: "noise",
      protective_purpose: "space",
      notes: "note",
    });
    const quality = service.createLibrary("quality", {
      name: "B",
      description: "d",
      embodiment_cues: "breathe",
      practices: "pause",
    });
    service.linkQuality(quality.id, { pattern_id: pattern.id }, "chosen");
    expect(service.listSessions(item.id, "draft").items).toHaveLength(0);
    const draft = service.startSession(item.id);
    expect(service.listSessions(item.id, "draft").items[0]?.id).toBe(draft.id);
    service.unlinkQuality(quality.id, { pattern_id: pattern.id });
    expect(() => service.getLibrary("pattern", crypto.randomUUID())).toThrow();
    expect(() => service.updateLibrary("quality", quality.id, {})).toThrow();
    expect(() =>
      service.updateLibrary("quality", quality.id, { bad: "x" }),
    ).toThrow();
    expect(() =>
      service.updateLibrary("quality", quality.id, { name: "" }),
    ).toThrow();
    expect(() =>
      service.updateLibrary("quality", quality.id, { status: "bad" }),
    ).toThrow();
  });
  it("handles missing attachments and cleans files on disturbance cascade", () => {
    const item = capture();
    expect(() =>
      service.addLinkAttachment(item.id, "bad", "not a url"),
    ).toThrow();
    expect(() => service.deleteAttachment(crypto.randomUUID())).toThrow();
    expect(() =>
      service.addManagedAttachment(item.id, "empty", "x.txt", "text/plain", ""),
    ).toThrow();
    const imports = join(dir, "imports");
    mkdirSync(imports);
    writeFileSync(join(imports, "private.txt"), "content");
    const file = service.importAttachment(
      item.id,
      "private",
      join(imports, "private.txt"),
      imports,
      "text/plain",
    );
    const path = join(dir, "attachments", file.filename!);
    service.deleteDisturbance(item.id);
    expect(existsSync(path)).toBe(false);
    expect(() =>
      service.createDisturbance({ title: "new" }, "capture-1"),
    ).toThrow();
  });
  it("supports in-memory storage and default service options", () => {
    const memory = openDatabase(":memory:");
    const local = new FreedomService(memory, dir);
    const item = local.createDisturbance({ title: "now" }, "now").record;
    expect(item.created_at).toMatch(/Z$/);
    expect(local.listDisturbances({ statuses: ["inbox"] }).items).toHaveLength(
      1,
    );
    expect(local.listDisturbances({ statuses: ["ready"] }).items).toHaveLength(
      0,
    );
    memory.close();
  });
  it("exports beyond one page and replays library creation", () => {
    for (let i = 0; i < 101; i++)
      service.createDisturbance({ title: `item ${i}` }, `many-${i}`);
    const pattern = service.createLibrary(
      "pattern",
      { name: "Retry safe" },
      "pattern-key",
    );
    expect(
      service.createLibrary("pattern", { name: "Retry safe" }, "pattern-key")
        .id,
    ).toBe(pattern.id);
    expect(() =>
      service.createLibrary("pattern", { name: "Changed" }, "pattern-key"),
    ).toThrow();
    const artifact = service.exportData("json").path;
    expect(
      JSON.parse(readFileSync(join(artifact, "data.json"), "utf8"))
        .disturbances,
    ).toHaveLength(101);
  });
  it("rolls back library creation when its retry receipt cannot commit", () => {
    db.exec(`
      CREATE TRIGGER reject_pattern_receipt
      BEFORE INSERT ON idempotency
      WHEN NEW.operation = 'create_pattern'
      BEGIN
        SELECT RAISE(ABORT, 'receipt rejected');
      END;
    `);

    expect(() =>
      service.createLibrary(
        "pattern",
        { name: "Must be atomic" },
        "atomic-key",
      ),
    ).toThrow();
    expect(service.listLibrary("pattern").items).toEqual([]);
  });
  it("rolls back reflection start when its retry receipt cannot commit", () => {
    const item = capture();
    db.exec(`
      CREATE TRIGGER reject_start_receipt
      BEFORE INSERT ON idempotency
      WHEN NEW.operation = 'start_repatterning'
      BEGIN
        SELECT RAISE(ABORT, 'receipt rejected');
      END;
    `);

    expect(() => service.startSession(item.id, "atomic-start")).toThrow();
    expect(service.getDisturbance(item.id).status).toBe("inbox");
    expect(service.listSessions().items).toEqual([]);
  });
  it("keeps a newer draft active when older history is deleted", () => {
    const item = capture();
    const old = service.startSession(item.id);
    service.finishSession(old.id, "completed", true);
    service.transition(item.id, "ready");
    const draft = service.startSession(item.id);
    service.deleteSession(old.id);
    expect(service.getDisturbance(item.id).status).toBe("in_repatterning");
    expect(service.startSession(item.id).id).toBe(draft.id);
  });
  it("paginates libraries and sessions and replays reflection starts", () => {
    const item = capture();
    const started = service.startSession(item.id);
    expect(service.startSession(item.id, "start-key").id).toBe(started.id);
    service.finishSession(started.id, "abandoned");
    expect(service.startSession(item.id, "start-key").id).toBe(started.id);
    expect(() =>
      service.startSession(capture("other", "other").id, "start-key"),
    ).toThrow();
    for (let i = 0; i < 3; i++)
      service.createLibrary("quality", { name: `q${i}` });
    const first = service.listLibrary("quality", false, 2);
    expect(first.items).toHaveLength(2);
    expect(
      service.listLibrary("quality", false, 2, first.next_cursor!).items,
    ).toHaveLength(1);
    const sessions = service.listSessions(undefined, undefined, 1);
    expect(sessions.items).toHaveLength(1);
  });
  it("restores an archived integrated disturbance", () => {
    const item = capture();
    const draft = service.startSession(item.id);
    service.finishSession(draft.id, "completed", true);
    service.transition(item.id, "archived");
    expect(service.transition(item.id, "integrated").status).toBe("integrated");
  });
  it("repairs an archived restore target after deleting its last completion", () => {
    const item = capture();
    const completed = service.startSession(item.id);
    service.finishSession(completed.id, "completed", true);
    service.transition(item.id, "archived");

    service.deleteSession(completed.id);

    const archived = service.getDisturbance(item.id);
    expect(archived.status).toBe("archived");
    expect(archived.archived_from).toBe("ready");
    expect(service.transition(item.id, "ready").status).toBe("ready");
  });
});
