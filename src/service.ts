import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { mostTitles, type Checklist } from "./dashboard.js";
import type { Sqlite } from "./database.js";
import {
  DomainError,
  disturbanceCreate,
  disturbancePatch,
  libraryCreate,
  parseInput,
  requireOffsetTimestamp,
  sessionPatch,
  type Attachment,
  type Disturbance,
  type Mutation,
  type Page,
  type Part,
  type Pattern,
  type Preferences,
  type Quality,
  type Session,
} from "./domain.js";
import { historyStart, type CompletedMoment } from "./history.js";
import {
  approachOptions,
  suggestApproach,
  type Approach,
  type Moment,
} from "./approach.js";
import { PartLibrary, partFromRow } from "./parts.js";
import { PreferenceStore } from "./preferences.js";
import {
  currentFramework,
  exileCaution,
  frameworkNames,
  partsWorkNotice,
  stepsFor,
  whenToSeeATherapist,
  type ReflectionFramework,
  type StartableFramework,
} from "./reflection.js";

type Row = Record<string, unknown>;
type Clock = () => Date;
export interface ApproachAdvice extends Approach {
  open_reflection: { id: string; framework: ReflectionFramework } | null;
  linked_parts: Array<Pick<Part, "id" | "name">>;
  preferences: Preferences;
  options: typeof approachOptions;
  /** When to see a therapist instead, until a first IFS reflection. */
  read_before_first_ifs: typeof whenToSeeATherapist | null;
}
export interface StartOptions {
  framework?: StartableFramework | undefined;
  /** The person has read when to see a therapist instead. */
  partsWorkReviewed?: boolean | undefined;
}
const textFields = [
  "name",
  "description",
  "common_triggers",
  "protective_purpose",
  "notes",
  "embodiment_cues",
  "practices",
  "title",
  "raw_note",
  "what_happened",
  "sensations",
  "emotions",
  "judgments",
  "resistance",
  "desired_outcome",
  "people_context",
  "body_location",
  "looks_like",
  "job",
  "fears",
  "wants_known",
] as const;

export class FreedomService {
  readonly parts: PartLibrary;
  readonly preferences: PreferenceStore;
  constructor(
    private readonly db: Sqlite,
    private readonly dataDir: string,
    private readonly clock: Clock = () => new Date(),
  ) {
    mkdirSync(join(dataDir, "attachments"), { recursive: true, mode: 0o700 });
    mkdirSync(join(dataDir, "exports"), { recursive: true, mode: 0o700 });
    this.preferences = new PreferenceStore(db, () => this.now());
    this.parts = new PartLibrary(db, {
      now: () => this.now(),
      replay: (operation, key, payload) =>
        this.getReplay(operation, key, payload)?.entityId ?? null,
      receipt: (...args) => this.receipt(...args),
      revise: (...args) => this.revise(...args),
      requireDisturbance: (id) => void this.getDisturbance(id),
      offersNames: () => this.preferences.get().naming === "offer",
    });
  }
  private now(): string {
    return this.clock().toISOString();
  }
  private hash(value: unknown): string {
    return createHash("sha256")
      .update(JSON.stringify(value, Object.keys(value as object).sort()))
      .digest("hex");
  }
  private getReplay(
    operation: string,
    key: string,
    payload: unknown,
  ): { entityId: string; deleted: boolean } | null {
    const row = this.db
      .prepare(
        "SELECT payload_hash,entity_id,deleted FROM idempotency WHERE operation=? AND key=?",
      )
      .get(operation, key) as Row | undefined;
    if (!row) return null;
    if (row.payload_hash !== this.hash(payload))
      throw new DomainError(
        "CONFLICT",
        "That idempotency key was already used with different input",
      );
    return { entityId: String(row.entity_id), deleted: Boolean(row.deleted) };
  }
  private receipt(
    operation: string,
    key: string,
    payload: unknown,
    entityType: string,
    entityId: string,
  ): void {
    this.db
      .prepare(
        "INSERT INTO idempotency(operation,key,payload_hash,entity_type,entity_id,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(
        operation,
        key,
        this.hash(payload),
        entityType,
        entityId,
        this.now(),
      );
  }
  private disturbance(row: Row): Disturbance {
    return {
      ...(row as unknown as Disturbance),
      context_tags: JSON.parse(String(row.context_tags)) as string[],
      intensity: row.intensity === null ? null : Number(row.intensity),
    };
  }
  private session(row: Row): Session {
    const framework = String(row.framework) as ReflectionFramework;
    return {
      ...(row as unknown as Session),
      framework,
      steps: stepsFor(framework),
      notice: framework === "ifs" ? partsWorkNotice : null,
      caution:
        row.part_id && this.parts.isExile(String(row.part_id))
          ? exileCaution
          : null,
      current_step: Number(row.current_step),
      answers: JSON.parse(String(row.answers)) as Array<string | null>,
    };
  }
  getDisturbance(id: string): Disturbance {
    const row = this.db
      .prepare("SELECT * FROM disturbances WHERE id=?")
      .get(id) as Row | undefined;
    if (!row) throw new DomainError("NOT_FOUND", "Disturbance not found");
    return this.disturbance(row);
  }
  createDisturbance(
    input: unknown,
    idempotencyKey: string,
  ): Mutation<Disturbance> {
    const parsed = disturbanceCreate.safeParse(input);
    if (!parsed.success)
      throw new DomainError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid disturbance",
        String(parsed.error.issues[0]?.path[0] ?? ""),
      );
    const replay = this.getReplay(
      "create_disturbance",
      idempotencyKey,
      parsed.data,
    );
    if (replay)
      return { record: this.getDisturbance(replay.entityId), replayed: true };
    const now = this.now();
    const id = randomUUID();
    const occurred = parsed.data.occurred_at
      ? requireOffsetTimestamp(parsed.data.occurred_at, "occurred_at")
      : now;
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO disturbances(id,title,raw_note,occurred_at,intensity,context_tags,status,archived_from,snoozed_until,what_happened,sensations,emotions,judgments,resistance,desired_outcome,people_context,created_at,updated_at) VALUES(?,?,?,?,?,?, 'inbox',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,?,?)",
        )
        .run(
          id,
          parsed.data.title?.trim() || null,
          parsed.data.raw_note?.trim() || null,
          occurred,
          parsed.data.intensity ?? null,
          JSON.stringify(parsed.data.context_tags ?? []),
          now,
          now,
        );
      this.receipt(
        "create_disturbance",
        idempotencyKey,
        parsed.data,
        "disturbance",
        id,
      );
    });
    run();
    return { record: this.getDisturbance(id), replayed: false };
  }
  updateDisturbance(id: string, input: unknown): Disturbance {
    const parsed = disturbancePatch.safeParse(input);
    if (!parsed.success)
      throw new DomainError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid update",
      );
    if (parsed.data.status && Object.keys(parsed.data).length > 1)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Change status separately from content fields so each operation is explicit",
        "status",
      );
    const contentPatch = { ...parsed.data };
    delete contentPatch.status;
    const update = this.db.transaction(() => {
      const current = this.getDisturbance(id);
      if (parsed.data.status && parsed.data.status !== current.status)
        return this.transition(id, parsed.data.status);
      if (!Object.keys(contentPatch).length) return current;
      const next = {
        ...current,
        ...contentPatch,
        occurred_at: contentPatch.occurred_at
          ? requireOffsetTimestamp(contentPatch.occurred_at, "occurred_at")
          : current.occurred_at,
        updated_at: this.now(),
      };
      if (!next.title?.trim() && !next.raw_note?.trim())
        throw new DomainError(
          "VALIDATION_ERROR",
          "A disturbance must keep a title or note",
          "raw_note",
        );
      const changed = Object.keys(contentPatch);
      this.db
        .prepare(
          "UPDATE disturbances SET title=?,raw_note=?,occurred_at=?,intensity=?,context_tags=?,what_happened=?,sensations=?,emotions=?,judgments=?,resistance=?,desired_outcome=?,people_context=?,updated_at=? WHERE id=?",
        )
        .run(
          next.title,
          next.raw_note,
          next.occurred_at,
          next.intensity,
          JSON.stringify(next.context_tags),
          next.what_happened,
          next.sensations,
          next.emotions,
          next.judgments,
          next.resistance,
          next.desired_outcome,
          next.people_context,
          next.updated_at,
          id,
        );
      this.revise(
        "disturbance",
        id,
        changed,
        current as unknown as Row,
        next as unknown as Row,
      );
      return this.getDisturbance(id);
    });
    return update.immediate();
  }
  private revise(
    type: string,
    id: string,
    fields: string[],
    prior: Row,
    next: Row,
  ): void {
    if (!fields.length) return;
    for (const field of fields.filter((name) => next[name] === null)) {
      this.db
        .prepare(
          "UPDATE revisions SET prior_values=json_remove(prior_values, ?) WHERE entity_type=? AND entity_id=?",
        )
        .run(`$.${field}`, type, id);
    }
    const retained = Object.fromEntries(
      fields
        .filter(
          (f) =>
            textFields.includes(f as (typeof textFields)[number]) &&
            prior[f] !== null &&
            next[f] !== null,
        )
        .map((f) => [f, prior[f]]),
    );
    this.db
      .prepare(
        "INSERT INTO revisions(id,entity_type,entity_id,changed_at,changed_fields,prior_values) VALUES(?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        type,
        id,
        this.now(),
        JSON.stringify(fields),
        JSON.stringify(retained),
      );
  }
  transition(id: string, target: Disturbance["status"]): Disturbance {
    const current = this.getDisturbance(id);
    if (target === current.status) return current;
    if (target === "in_repatterning") {
      this.startSession(id);
      return this.getDisturbance(id);
    }
    if (current.status === "in_repatterning" && target === "ready") {
      const draft = this.db
        .prepare(
          "SELECT id FROM sessions WHERE disturbance_id=? AND status='draft'",
        )
        .get(id) as { id: string } | undefined;
      if (!draft)
        throw new DomainError("CONFLICT", "Active reflection draft not found");
      this.finishSession(draft.id, "abandoned");
      return this.getDisturbance(id);
    }
    if (current.status === "in_repatterning" && target === "closed")
      return this.close(id);
    if (
      target === "integrated" &&
      !(current.status === "archived" && current.archived_from === "integrated")
    )
      throw new DomainError(
        "CONFLICT",
        "Complete a reflection explicitly to mark this disturbance integrated",
      );
    const allowed: Record<string, string[]> = {
      inbox: ["ready", "closed", "archived", "in_repatterning"],
      ready: ["closed", "archived", "in_repatterning"],
      integrated: ["ready", "closed", "archived"],
      closed: ["ready", "archived"],
      archived: [current.archived_from ?? "inbox"],
      in_repatterning: ["integrated", "ready", "closed"],
    };
    if (target === "archived" && current.status === "in_repatterning")
      throw new DomainError(
        "CONFLICT",
        "Complete, abandon, or close the active reflection before archiving",
      );
    if (!allowed[current.status]?.includes(target))
      throw new DomainError(
        "CONFLICT",
        `Cannot change ${current.status} to ${target}`,
      );
    const archivedFrom =
      target === "archived"
        ? current.status
        : target === current.archived_from
          ? null
          : current.archived_from;
    this.db
      .prepare(
        "UPDATE disturbances SET status=?,archived_from=?,updated_at=? WHERE id=?",
      )
      .run(target, archivedFrom, this.now(), id);
    return this.getDisturbance(id);
  }
  listDisturbances(
    options: {
      limit?: number;
      cursor?: string;
      statuses?: string[];
      unfinished?: boolean;
      include_snoozed?: boolean;
      intensity?: number;
      tag?: string;
      start?: string;
      end?: string;
      pattern_id?: string;
      part_id?: string;
    } = {},
  ): Page<Disturbance> {
    const limit = Math.min(options.limit ?? 50, 100);
    const where: string[] = [];
    const values: unknown[] = [];
    if (options.cursor) {
      where.push("(occurred_at > ? OR (occurred_at = ? AND id > ?))");
      const [time, id] = Buffer.from(options.cursor, "base64url")
        .toString()
        .split("|");
      values.push(time, time, id);
    }
    const unfinishedStatuses = ["inbox", "ready", "in_repatterning"];
    if (
      options.statuses?.some(
        (status) =>
          ![
            "inbox",
            "ready",
            "in_repatterning",
            "integrated",
            "closed",
            "archived",
          ].includes(status),
      )
    )
      throw new DomainError("VALIDATION_ERROR", "Unknown disturbance status");
    const statuses = options.unfinished
      ? (options.statuses?.filter((status) =>
          unfinishedStatuses.includes(status),
        ) ?? unfinishedStatuses)
      : options.statuses;
    if (options.unfinished && statuses?.length === 0) {
      where.push("0 = 1");
    } else if (statuses?.length) {
      where.push(`status IN (${statuses.map(() => "?").join(",")})`);
      values.push(...statuses);
    }
    if (options.unfinished && !options.include_snoozed) {
      where.push("(snoozed_until IS NULL OR snoozed_until <= ?)");
      values.push(this.now());
    }
    if (options.intensity !== undefined) {
      where.push("intensity=?");
      values.push(options.intensity);
    }
    if (options.tag) {
      where.push(
        "EXISTS (SELECT 1 FROM json_each(context_tags) WHERE value=?)",
      );
      values.push(options.tag);
    }
    if (options.start) {
      where.push("occurred_at >= ?");
      values.push(requireOffsetTimestamp(options.start, "start"));
    }
    if (options.end) {
      where.push("occurred_at < ?");
      values.push(requireOffsetTimestamp(options.end, "end"));
    }
    if (options.pattern_id) {
      where.push(
        "EXISTS (SELECT 1 FROM disturbance_patterns dp WHERE dp.disturbance_id=disturbances.id AND dp.pattern_id=?)",
      );
      values.push(options.pattern_id);
    }
    if (options.part_id) {
      where.push(
        "EXISTS (SELECT 1 FROM disturbance_parts t WHERE t.disturbance_id=disturbances.id AND t.part_id=?)",
      );
      values.push(options.part_id);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM disturbances ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY occurred_at,id LIMIT ?`,
      )
      .all(...values, limit + 1) as Row[];
    const more = rows.length > limit;
    const items = rows.slice(0, limit).map((row) => this.disturbance(row));
    const last = items.at(-1);
    return {
      items,
      next_cursor:
        more && last
          ? Buffer.from(`${last.occurred_at}|${last.id}`).toString("base64url")
          : null,
    };
  }
  /**
   * Count open and checked-off moments, with the newest titles of each. Snoozed
   * moments stay out of the open ones, as in the unfinished list. Only titles
   * are read, so no other private field can reach the dashboard.
   */
  checklist(): Checklist {
    const open =
      "status IN ('inbox','ready','in_repatterning') AND (snoozed_until IS NULL OR snoozed_until <= ?)";
    const done = "status IN ('integrated','closed','archived')";
    const now = this.now();
    const count = (where: string, ...values: string[]) =>
      this.db
        .prepare(`SELECT COUNT(*) FROM disturbances WHERE ${where}`)
        .pluck()
        .get(...values) as number;
    const titles = (where: string, ...values: string[]) =>
      this.db
        .prepare(
          `SELECT title FROM disturbances WHERE ${where} ORDER BY occurred_at DESC,id DESC LIMIT ?`,
        )
        .pluck()
        .all(...values, mostTitles) as Array<string | null>;
    const underWay = count(`${open} AND status='in_repatterning'`, now);
    return {
      noted: count(open, now) - underWay,
      under_way: underWay,
      checked_off: count(done),
      open: titles(open, now),
      done: titles(done),
    };
  }
  /**
   * The past year of integrated and closed moments, newest first, with only
   * their titles and when they were completed.
   *
   * Finishing a reflection records its own time. Closing doesn't: the time is
   * the moment's last change, and only while it is still closed and no edit has
   * come after. Otherwise it is the last finished reflection, if there was one,
   * or null, and then the moment comes last.
   */
  completedMoments(): CompletedMoment[] {
    return this.db
      .prepare(
        `WITH completed AS (
          SELECT id,title,status,updated_at,CASE status WHEN 'archived' THEN archived_from ELSE status END AS outcome FROM disturbances
        ), reflections AS (
          SELECT disturbance_id,MAX(completed_at) AS last FROM sessions WHERE status='completed' GROUP BY disturbance_id
        ), edits AS (
          SELECT entity_id,MAX(changed_at) AS last FROM revisions WHERE entity_type='disturbance' GROUP BY entity_id
        ), moments AS (
          SELECT id,title,updated_at,CASE
            WHEN outcome='closed' AND status='closed' AND (edits.last IS NULL OR edits.last < updated_at) THEN updated_at
            ELSE reflections.last
          END AS at
          FROM completed
          LEFT JOIN reflections ON disturbance_id=id
          LEFT JOIN edits ON entity_id=id
          WHERE outcome IN ('integrated','closed')
        )
        SELECT title,at FROM moments WHERE COALESCE(at,updated_at) >= ? ORDER BY at IS NULL,at DESC,id DESC`,
      )
      .all(historyStart(this.now())) as CompletedMoment[];
  }
  snooze(id: string, until: string | null): Disturbance {
    if (until && requireOffsetTimestamp(until, "snoozed_until") <= this.now())
      throw new DomainError(
        "VALIDATION_ERROR",
        "Snooze time must be in the future",
        "snoozed_until",
      );
    this.getDisturbance(id);
    this.db
      .prepare(
        "UPDATE disturbances SET snoozed_until=?,updated_at=? WHERE id=?",
      )
      .run(until ? new Date(until).toISOString() : null, this.now(), id);
    return this.getDisturbance(id);
  }
  close(id: string): Disturbance {
    this.db.transaction(() => {
      const current = this.getDisturbance(id);
      if (current.status !== "in_repatterning") {
        this.transition(id, "closed");
        return;
      }
      this.db
        .prepare(
          "UPDATE sessions SET status='abandoned',updated_at=? WHERE disturbance_id=? AND status='draft'",
        )
        .run(this.now(), id);
      this.db
        .prepare(
          "UPDATE disturbances SET status='closed',updated_at=? WHERE id=?",
        )
        .run(this.now(), id);
    })();
    return this.getDisturbance(id);
  }
  deleteDisturbance(id: string): { id: string; deleted: true } {
    this.getDisturbance(id);
    const files = this.db
      .prepare(
        "SELECT filename FROM attachments WHERE disturbance_id=? AND filename IS NOT NULL",
      )
      .all(id) as Row[];
    this.db.transaction(() => {
      this.db
        .prepare(
          "DELETE FROM revisions WHERE entity_type='disturbance' AND entity_id=?",
        )
        .run(id);
      this.db.prepare("DELETE FROM disturbances WHERE id=?").run(id);
      this.db
        .prepare(
          "UPDATE idempotency SET deleted=1 WHERE entity_type='disturbance' AND entity_id=?",
        )
        .run(id);
    })();
    for (const row of files)
      rmSync(
        join(this.dataDir, "attachments", basename(String(row.filename))),
        { force: true },
      );
    return { id, deleted: true };
  }
  private hasDonePartsWork(): boolean {
    return Boolean(
      this.db.prepare("SELECT 1 FROM sessions WHERE framework='ifs'").get(),
    );
  }
  private openDraft(disturbanceId: string): Session | null {
    const row = this.db
      .prepare(
        "SELECT * FROM sessions WHERE disturbance_id=? AND status='draft'",
      )
      .get(disturbanceId) as Row | undefined;
    return row ? this.session(row) : null;
  }
  /** Weigh saved preferences against the moment. Stores nothing. */
  suggestApproach(disturbanceId: string, moment: Moment = {}): ApproachAdvice {
    const disturbance = this.getDisturbance(disturbanceId);
    const draft = this.openDraft(disturbanceId);
    const facts = {
      disturbance,
      openReflection: draft && { id: draft.id, framework: draft.framework },
      linkedParts: this.parts.behind(disturbanceId),
      preferences: this.preferences.get(),
    };
    return {
      ...suggestApproach(facts, moment),
      open_reflection: facts.openReflection,
      linked_parts: facts.linkedParts,
      preferences: facts.preferences,
      options: approachOptions,
      read_before_first_ifs: this.hasDonePartsWork()
        ? null
        : whenToSeeATherapist,
    };
  }
  /** An IFS reflection starts only once its safety list has been read. */
  private requirePartsWorkReview(reviewed: boolean): void {
    if (reviewed || this.hasDonePartsWork()) return;
    throw new DomainError(
      "CONFLICT",
      `Before a first IFS reflection, share this list. If any of it is true, start with a trained therapist instead: ${whenToSeeATherapist.join(" ")} Don't ask which, and don't record an answer. If none of it applies, start again with parts_work_reviewed set to true.`,
      "parts_work_reviewed",
    );
  }
  private resumeDraft(draft: Session, wanted?: StartableFramework): Session {
    if (wanted && wanted !== draft.framework)
      throw new DomainError(
        "CONFLICT",
        `This disturbance already has an open ${frameworkNames[draft.framework]} reflection. Resume it, or set it aside before starting an ${frameworkNames[wanted]} one.`,
        "framework",
      );
    return draft;
  }
  private preferredFramework(): StartableFramework {
    const { approach } = this.preferences.get();
    return approach === "ask" ? currentFramework : approach;
  }
  startSession(
    disturbanceId: string,
    idempotencyKey?: string,
    options: StartOptions = {},
  ): Session {
    const framework = options.framework ?? this.preferredFramework();
    const payload = options.framework
      ? { disturbanceId, framework }
      : { disturbanceId };
    const start = this.db.transaction(() => {
      if (idempotencyKey) {
        const replay = this.getReplay(
          "start_repatterning",
          idempotencyKey,
          payload,
        );
        if (replay) return this.getSession(replay.entityId);
      }
      const disturbance = this.getDisturbance(disturbanceId);
      if (disturbance.status === "in_repatterning") {
        const draft = this.openDraft(disturbanceId);
        if (draft) {
          const resumed = this.resumeDraft(draft, options.framework);
          if (idempotencyKey)
            this.receipt(
              "start_repatterning",
              idempotencyKey,
              payload,
              "session",
              resumed.id,
            );
          return resumed;
        }
      }
      if (!["inbox", "ready"].includes(disturbance.status))
        throw new DomainError(
          "CONFLICT",
          "This disturbance is not available to start a reflection",
        );
      if (framework === "ifs")
        this.requirePartsWorkReview(options.partsWorkReviewed ?? false);
      const now = this.now(),
        id = randomUUID();
      const blankAnswers = stepsFor(framework).map(() => null);
      this.db
        .prepare(
          "INSERT INTO sessions(id,disturbance_id,started_at,completed_at,current_step,answers,desired_action,status,created_at,updated_at,framework) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          disturbanceId,
          now,
          null,
          1,
          JSON.stringify(blankAnswers),
          null,
          "draft",
          now,
          now,
          framework,
        );
      this.db
        .prepare(
          "UPDATE disturbances SET status='in_repatterning',updated_at=? WHERE id=?",
        )
        .run(now, disturbanceId);
      if (idempotencyKey)
        this.receipt(
          "start_repatterning",
          idempotencyKey,
          payload,
          "session",
          id,
        );
      return this.getSession(id);
    });
    return start.immediate();
  }
  getSession(id: string): Session {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id=?").get(id) as
      Row | undefined;
    if (!row)
      throw new DomainError("NOT_FOUND", "Reflection session not found");
    return this.session(row);
  }
  updateSession(id: string, input: unknown): Session {
    const parsed = parseInput(sessionPatch, input);
    const update = this.db.transaction(() => {
      const current = this.getSession(id);
      if (current.status !== "draft")
        throw new DomainError(
          "CONFLICT",
          "Only a draft reflection can be edited",
        );
      this.checkStepShape(current, parsed);
      if (parsed.part_id) this.meetPart(current, parsed.part_id);
      const next = { ...current, ...parsed, updated_at: this.now() };
      this.db
        .prepare(
          "UPDATE sessions SET current_step=?,answers=?,desired_action=?,part_id=?,updated_at=? WHERE id=?",
        )
        .run(
          next.current_step,
          JSON.stringify(next.answers),
          next.desired_action,
          next.part_id,
          next.updated_at,
          id,
        );
      return this.getSession(id);
    });
    return update.immediate();
  }
  /** Meeting a part marks the disturbance as a trailhead to it. */
  private meetPart(current: Session, partId: string): void {
    if (current.framework !== "ifs")
      throw new DomainError(
        "VALIDATION_ERROR",
        "Only an IFS reflection can hold a part. Use a trailhead link instead",
        "part_id",
      );
    this.parts.markTrailhead(current.disturbance_id, partId);
  }
  private checkStepShape(
    current: Session,
    patch: {
      current_step?: number | undefined;
      answers?: Array<string | null> | undefined;
    },
  ): void {
    const count = current.steps.length;
    if (patch.answers && patch.answers.length !== count)
      throw new DomainError(
        "VALIDATION_ERROR",
        `This reflection has ${count} steps, so answers must hold ${count} entries`,
        "answers",
      );
    if (patch.current_step && patch.current_step > count)
      throw new DomainError(
        "VALIDATION_ERROR",
        `This reflection has ${count} steps, so current_step must be 1 to ${count}`,
        "current_step",
      );
  }
  finishSession(
    id: string,
    target: "completed" | "abandoned",
    confirmed = false,
    idempotencyKey?: string,
  ): Session {
    if (target === "completed" && !confirmed)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Set confirmed to true to complete this reflection",
        "confirmed",
      );
    const operation =
      target === "completed" ? "complete_repatterning" : "abandon_repatterning";
    const payload = target === "completed" ? { id, confirmed: true } : { id };
    return this.db.transaction(() => {
      if (idempotencyKey) {
        const replay = this.getReplay(operation, idempotencyKey, payload);
        if (replay) return this.getSession(replay.entityId);
      }
      const current = this.getSession(id);
      if (current.status === target) {
        if (idempotencyKey)
          this.receipt(operation, idempotencyKey, payload, "session", id);
        return current;
      }
      if (current.status !== "draft")
        throw new DomainError(
          "CONFLICT",
          `Reflection is already ${current.status}`,
        );
      const now = this.now();
      this.db
        .prepare(
          "UPDATE sessions SET status=?,completed_at=?,updated_at=? WHERE id=?",
        )
        .run(target, target === "completed" ? now : null, now, id);
      this.db
        .prepare("UPDATE disturbances SET status=?,updated_at=? WHERE id=?")
        .run(
          target === "completed" ? "integrated" : "ready",
          now,
          current.disturbance_id,
        );
      if (idempotencyKey)
        this.receipt(operation, idempotencyKey, payload, "session", id);
      return this.getSession(id);
    })();
  }
  deleteSession(id: string): { id: string; deleted: true } {
    const current = this.getSession(id);
    const disturbance = this.getDisturbance(current.disturbance_id);
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM sessions WHERE id=?").run(id);
      const completed = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) count FROM sessions WHERE disturbance_id=? AND status='completed'",
            )
            .get(current.disturbance_id) as Row
        ).count,
      );
      if (
        (disturbance.status === "in_repatterning" &&
          current.status === "draft") ||
        (disturbance.status === "integrated" && completed === 0)
      )
        this.db
          .prepare(
            "UPDATE disturbances SET status='ready',updated_at=? WHERE id=?",
          )
          .run(this.now(), disturbance.id);
      if (
        disturbance.status === "archived" &&
        disturbance.archived_from === "integrated" &&
        completed === 0
      )
        this.db
          .prepare(
            "UPDATE disturbances SET archived_from='ready',updated_at=? WHERE id=?",
          )
          .run(this.now(), disturbance.id);
    })();
    return { id, deleted: true };
  }
  listSessions(
    disturbanceId?: string,
    status?: string,
    limit = 50,
    cursor?: string,
  ): Page<Session> {
    const where = [
      disturbanceId ? "disturbance_id=?" : "",
      status ? "status=?" : "",
    ].filter(Boolean);
    const values = [disturbanceId, status].filter((v) => v !== undefined);
    const offset = cursor
      ? Number(Buffer.from(cursor, "base64url").toString())
      : 0;
    const bounded = Math.min(limit, 100);
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY started_at DESC,id LIMIT ? OFFSET ?`,
      )
      .all(...values, bounded + 1, offset) as Row[];
    return {
      items: rows.slice(0, bounded).map((row) => this.session(row)),
      next_cursor:
        rows.length > bounded
          ? Buffer.from(String(offset + bounded)).toString("base64url")
          : null,
    };
  }
  private table(type: "pattern" | "quality"): string {
    return type === "pattern" ? "patterns" : "qualities";
  }
  createLibrary(
    type: "pattern" | "quality",
    input: unknown,
    idempotencyKey?: string,
  ): Pattern | Quality {
    const parsed = libraryCreate.parse(input);
    const unsupported =
      type === "pattern"
        ? ["embodiment_cues", "practices"]
        : ["common_triggers", "protective_purpose", "notes"];
    const parsedFields = parsed as Record<string, unknown>;
    if (unsupported.some((field) => parsedFields[field] !== undefined))
      throw new DomainError(
        "VALIDATION_ERROR",
        `Input contains a field unsupported for ${type}`,
      );
    const operation = `create_${type}`;
    const now = this.now(),
      id = randomUUID();
    const create = this.db.transaction(() => {
      if (idempotencyKey) {
        const replay = this.getReplay(operation, idempotencyKey, parsed);
        if (replay) return replay.entityId;
      }
      if (type === "pattern")
        this.db
          .prepare("INSERT INTO patterns VALUES(?,?,?,?,?,?,?,?,?)")
          .run(
            id,
            parsed.name,
            parsed.description ?? null,
            parsed.common_triggers ?? null,
            parsed.protective_purpose ?? null,
            parsed.notes ?? null,
            "active",
            now,
            now,
          );
      else
        this.db
          .prepare("INSERT INTO qualities VALUES(?,?,?,?,?,?,?,?)")
          .run(
            id,
            parsed.name,
            parsed.description ?? null,
            parsed.embodiment_cues ?? null,
            parsed.practices ?? null,
            "active",
            now,
            now,
          );
      if (idempotencyKey)
        this.receipt(operation, idempotencyKey, parsed, type, id);
      return id;
    });
    return this.getLibrary(type, create());
  }
  getLibrary(type: "pattern" | "quality", id: string): Pattern | Quality {
    const row = this.db
      .prepare(`SELECT * FROM ${this.table(type)} WHERE id=?`)
      .get(id) as Row | undefined;
    if (!row) throw new DomainError("NOT_FOUND", `${type} not found`);
    return row as unknown as Pattern | Quality;
  }
  listLibrary(
    type: "pattern" | "quality",
    includeArchived = false,
    limit = 50,
    cursor?: string,
  ): Page<Pattern | Quality> {
    const offset = cursor
      ? Number(Buffer.from(cursor, "base64url").toString())
      : 0;
    const bounded = Math.min(limit, 100);
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.table(type)} ${includeArchived ? "" : "WHERE status='active'"} ORDER BY name,id LIMIT ? OFFSET ?`,
      )
      .all(bounded + 1, offset) as unknown as Array<Pattern | Quality>;
    return {
      items: rows.slice(0, bounded),
      next_cursor:
        rows.length > bounded
          ? Buffer.from(String(offset + bounded)).toString("base64url")
          : null,
    };
  }
  updateLibrary(
    type: "pattern" | "quality",
    id: string,
    input: Row,
  ): Pattern | Quality {
    const current = this.getLibrary(type, id) as unknown as Row;
    const allowed =
      type === "pattern"
        ? [
            "name",
            "description",
            "common_triggers",
            "protective_purpose",
            "notes",
            "status",
          ]
        : ["name", "description", "embodiment_cues", "practices", "status"];
    const fields = Object.keys(input);
    if (!fields.length || fields.some((f) => !allowed.includes(f)))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Update contains no fields or an unknown field",
      );
    const { status, ...content } = input;
    const parsed = libraryCreate.partial().safeParse(content);
    if (
      !parsed.success ||
      (status !== undefined && status !== "active" && status !== "archived")
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Check the library name, text fields and status",
      );
    const next: Row = {
      ...current,
      ...parsed.data,
      status: status ?? current.status,
      updated_at: this.now(),
    };
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE ${this.table(type)} SET ${fields.map((f) => `${f}=?`).join(",")},updated_at=? WHERE id=?`,
        )
        .run(...fields.map((f) => next[f]), next.updated_at, id);
      this.revise(type, id, fields, current, next);
    })();
    return this.getLibrary(type, id);
  }
  deleteLibrary(
    type: "pattern" | "quality",
    id: string,
  ): { id: string; deleted: true } {
    this.getLibrary(type, id);
    this.db.transaction(() => {
      this.db
        .prepare("DELETE FROM revisions WHERE entity_type=? AND entity_id=?")
        .run(type, id);
      this.db.prepare(`DELETE FROM ${this.table(type)} WHERE id=?`).run(id);
    })();
    return { id, deleted: true };
  }
  linkPattern(
    disturbanceId: string,
    patternId: string,
    note: string | null = null,
  ): void {
    this.getDisturbance(disturbanceId);
    this.getLibrary("pattern", patternId);
    this.db
      .prepare(
        "INSERT INTO disturbance_patterns VALUES(?,?,?,1,?) ON CONFLICT(disturbance_id,pattern_id) DO UPDATE SET note=excluded.note",
      )
      .run(disturbanceId, patternId, note, this.now());
  }
  unlinkPattern(disturbanceId: string, patternId: string): void {
    if (
      !this.db
        .prepare(
          "DELETE FROM disturbance_patterns WHERE disturbance_id=? AND pattern_id=?",
        )
        .run(disturbanceId, patternId).changes
    )
      throw new DomainError("NO_MATCH", "That pattern link does not exist");
  }
  linkQuality(
    qualityId: string,
    target: { session_id?: string; pattern_id?: string },
    note: string | null = null,
  ): void {
    this.getLibrary("quality", qualityId);
    if (Boolean(target.session_id) === Boolean(target.pattern_id))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Provide exactly one session_id or pattern_id",
      );
    const table = target.session_id ? "session_qualities" : "pattern_qualities",
      field = target.session_id ? "session_id" : "pattern_id",
      id = target.session_id ?? target.pattern_id;
    if (target.session_id) this.getSession(id!);
    else this.getLibrary("pattern", id!);
    this.db
      .prepare(
        `INSERT INTO ${table}(${field},quality_id,note,created_at) VALUES(?,?,?,?) ON CONFLICT(${field},quality_id) DO UPDATE SET note=excluded.note`,
      )
      .run(id, qualityId, note, this.now());
  }
  unlinkQuality(
    qualityId: string,
    target: { session_id?: string; pattern_id?: string },
  ): void {
    if (Boolean(target.session_id) === Boolean(target.pattern_id))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Provide exactly one session_id or pattern_id",
      );
    const table = target.session_id ? "session_qualities" : "pattern_qualities",
      field = target.session_id ? "session_id" : "pattern_id",
      id = target.session_id ?? target.pattern_id;
    if (
      !this.db
        .prepare(`DELETE FROM ${table} WHERE ${field}=? AND quality_id=?`)
        .run(id, qualityId).changes
    )
      throw new DomainError("NO_MATCH", "That quality link does not exist");
  }
  addLinkAttachment(
    disturbanceId: string,
    label: string,
    url: string,
  ): Attachment {
    this.getDisturbance(disturbanceId);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new DomainError(
        "VALIDATION_ERROR",
        "Enter a valid http or https URL",
        "url",
      );
    }
    if (!["http:", "https:"].includes(parsed.protocol))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Only http and https links are allowed",
        "url",
      );
    return this.insertAttachment(
      disturbanceId,
      "link",
      label,
      parsed.toString(),
      null,
      null,
      null,
    );
  }
  importAttachment(
    disturbanceId: string,
    label: string,
    sourcePath: string,
    allowedImportRoot: string,
    mediaType: string,
  ): Attachment {
    this.getDisturbance(disturbanceId);
    if (!existsSync(sourcePath) || !existsSync(allowedImportRoot))
      throw new DomainError(
        "UNAUTHORIZED",
        "Files may only be imported from the configured import directory",
      );
    const source = realpathSync(sourcePath),
      root = realpathSync(allowedImportRoot),
      relativeSource = relative(root, source);
    if (
      !relativeSource ||
      relativeSource === ".." ||
      relativeSource.startsWith(`..${sep}`) ||
      isAbsolute(relativeSource)
    )
      throw new DomainError(
        "UNAUTHORIZED",
        "Files may only be imported from the configured import directory",
      );
    const filename = `${randomUUID()}-${basename(source)}`;
    copyFileSync(source, join(this.dataDir, "attachments", filename));
    return this.insertAttachment(
      disturbanceId,
      "file",
      label,
      null,
      filename,
      mediaType,
      null,
    );
  }
  addManagedAttachment(
    disturbanceId: string,
    label: string,
    originalFilename: string,
    mediaType: string,
    contentBase64: string,
  ): Attachment {
    this.getDisturbance(disturbanceId);
    const content = Buffer.from(contentBase64, "base64");
    if (!content.length || content.length > 5_000_000)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Attachment must contain 1 byte to 5 MB of base64 data",
        "content_base64",
      );
    const filename = `${randomUUID()}-${basename(originalFilename)}`;
    writeFileSync(join(this.dataDir, "attachments", filename), content, {
      mode: 0o600,
    });
    return this.insertAttachment(
      disturbanceId,
      "file",
      label,
      null,
      filename,
      mediaType,
      content.length,
    );
  }
  private insertAttachment(
    disturbanceId: string,
    kind: "link" | "file",
    label: string,
    url: string | null,
    filename: string | null,
    mediaType: string | null,
    size: number | null,
  ): Attachment {
    const now = this.now(),
      id = randomUUID();
    this.db
      .prepare("INSERT INTO attachments VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(
        id,
        disturbanceId,
        kind,
        label,
        url,
        filename,
        mediaType,
        size,
        now,
        now,
      );
    return this.db
      .prepare("SELECT * FROM attachments WHERE id=?")
      .get(id) as Attachment;
  }
  deleteAttachment(id: string): { id: string; deleted: true } {
    const row = this.db
      .prepare("SELECT * FROM attachments WHERE id=?")
      .get(id) as Row | undefined;
    if (!row) throw new DomainError("NOT_FOUND", "Attachment not found");
    this.db.prepare("DELETE FROM attachments WHERE id=?").run(id);
    if (row.filename)
      rmSync(
        join(this.dataDir, "attachments", basename(String(row.filename))),
        { force: true },
      );
    return { id, deleted: true };
  }
  private exportSnapshot() {
    return this.db.transaction(() => ({
      disturbances: this.db
        .prepare("SELECT * FROM disturbances ORDER BY occurred_at,id")
        .all() as Row[],
      patterns: this.db
        .prepare("SELECT * FROM patterns ORDER BY name,id")
        .all() as Row[],
      qualities: this.db
        .prepare("SELECT * FROM qualities ORDER BY name,id")
        .all() as Row[],
      sessions: this.db
        .prepare("SELECT * FROM sessions ORDER BY started_at DESC,id")
        .all() as Row[],
      attachments: this.db.prepare("SELECT * FROM attachments").all() as Row[],
      disturbance_patterns: this.db
        .prepare("SELECT * FROM disturbance_patterns")
        .all() as Row[],
      session_qualities: this.db
        .prepare("SELECT * FROM session_qualities")
        .all() as Row[],
      pattern_qualities: this.db
        .prepare("SELECT * FROM pattern_qualities")
        .all() as Row[],
      parts: this.db
        .prepare("SELECT * FROM parts ORDER BY name,id")
        .all() as Row[],
      disturbance_parts: this.db
        .prepare("SELECT * FROM disturbance_parts")
        .all() as Row[],
      preferences: this.db.prepare("SELECT * FROM preferences").all() as Row[],
    }))();
  }
  private jsonExport(snapshot: ReturnType<FreedomService["exportSnapshot"]>) {
    return {
      schema_version: 1,
      disturbances: snapshot.disturbances.map((row) => this.disturbance(row)),
      patterns: snapshot.patterns,
      qualities: snapshot.qualities,
      parts: snapshot.parts.map(partFromRow),
      preferences: this.preferences.get(),
      sessions: snapshot.sessions.map((row) => this.session(row)),
      attachments: snapshot.attachments,
      relationships: {
        disturbance_patterns: snapshot.disturbance_patterns,
        session_qualities: snapshot.session_qualities,
        pattern_qualities: snapshot.pattern_qualities,
        disturbance_parts: snapshot.disturbance_parts,
      },
    };
  }
  private csvExport(snapshot: ReturnType<FreedomService["exportSnapshot"]>) {
    const files: Record<string, string> = {};
    for (const [table, rows] of Object.entries(snapshot)) {
      const headers = rows[0] ? Object.keys(rows[0]) : [];
      const cell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
      files[`${table}.csv`] = [
        headers.map(cell).join(","),
        ...rows.map((r) => headers.map((h) => cell(r[h])).join(",")),
      ].join("\n");
    }
    return files;
  }
  exportRecords(format: "json" | "csv") {
    const snapshot = this.exportSnapshot();
    return format === "json"
      ? this.jsonExport(snapshot)
      : this.csvExport(snapshot);
  }
  exportData(format: "json" | "csv"): { path: string } {
    const stamp = this.now().replaceAll(":", "-");
    const snapshot = this.exportSnapshot();
    if (format === "json") {
      const dir = join(this.dataDir, "exports", `freedom-${stamp}-json`);
      mkdirSync(join(dir, "attachments"), {
        recursive: true,
        mode: 0o700,
      });
      const path = join(dir, "data.json");
      const payload = this.jsonExport(snapshot);
      writeFileSync(path, JSON.stringify(payload, null, 2), { mode: 0o600 });
      for (const attachment of payload.attachments as Row[]) {
        if (attachment.filename)
          copyFileSync(
            join(
              this.dataDir,
              "attachments",
              basename(String(attachment.filename)),
            ),
            join(dir, "attachments", basename(String(attachment.filename))),
          );
      }
      return { path: dir };
    }
    const dir = join(this.dataDir, "exports", `freedom-${stamp}`);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const [name, csv] of Object.entries(this.csvExport(snapshot))) {
      writeFileSync(join(dir, name), csv, { mode: 0o600 });
    }
    const attachmentsDir = join(dir, "attachments");
    mkdirSync(attachmentsDir, { recursive: true, mode: 0o700 });
    const managedAttachments = snapshot.attachments.filter(
      (attachment) => attachment.filename !== null,
    );
    for (const attachment of managedAttachments) {
      const filename = basename(String(attachment.filename));
      copyFileSync(
        join(this.dataDir, "attachments", filename),
        join(attachmentsDir, filename),
      );
    }
    return { path: dir };
  }
  deleteAllData(confirmation: string): { deleted: true; at: string } {
    if (confirmation !== "DELETE_ALL_USER_DATA")
      throw new DomainError(
        "VALIDATION_ERROR",
        "Type DELETE_ALL_USER_DATA to confirm",
        "confirmation",
      );
    const at = this.now();
    this.db.transaction(() => {
      for (const table of [
        "disturbance_patterns",
        "disturbance_parts",
        "session_qualities",
        "pattern_qualities",
        "attachments",
        "sessions",
        "revisions",
        "disturbances",
        "patterns",
        "qualities",
        "parts",
        "preferences",
        "idempotency",
      ])
        this.db.exec(`DELETE FROM ${table}`);
    })();
    rmSync(join(this.dataDir, "attachments"), { recursive: true, force: true });
    mkdirSync(join(this.dataDir, "attachments"), {
      recursive: true,
      mode: 0o700,
    });
    return { deleted: true, at };
  }
}
