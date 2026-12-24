import { randomUUID } from "node:crypto";
import type { Sqlite } from "./database.js";
import {
  DomainError,
  parseInput,
  partCreate,
  partPatch,
  type Page,
  type Part,
  type PartWithTrailheads,
  type Trailhead,
} from "./domain.js";

type Row = Record<string, unknown>;

/** What the library needs from the journal it belongs to. */
export interface PartJournal {
  now(): string;
  replay(operation: string, key: string, payload: unknown): string | null;
  receipt(
    operation: string,
    key: string,
    payload: unknown,
    entityType: string,
    entityId: string,
  ): void;
  revise(
    type: string,
    id: string,
    fields: string[],
    prior: Row,
    next: Row,
  ): void;
  requireDisturbance(id: string): void;
}

const contentFields = [
  "name",
  "role",
  "description",
  "body_location",
  "looks_like",
  "job",
  "fears",
  "wants_known",
  "notes",
] as const;
const createOperation = "create_part";
const recentTrailheads = 20;

/**
 * The person's own library of parts.
 *
 * A part can be saved before it has a name, and a role is recorded only when
 * the person gives one. Links to disturbances are the trailheads that led
 * there; deleting a part never deletes a disturbance.
 */
export class PartLibrary {
  constructor(
    private readonly db: Sqlite,
    private readonly journal: PartJournal,
  ) {}

  create(input: unknown, idempotencyKey?: string): PartWithTrailheads {
    const parsed = parseInput(partCreate, input);
    const id = this.db.transaction(() => {
      const replayed = idempotencyKey
        ? this.journal.replay(createOperation, idempotencyKey, parsed)
        : null;
      if (replayed) return replayed;
      const created = randomUUID();
      const now = this.journal.now();
      this.db
        .prepare(
          `INSERT INTO parts(id,${contentFields.join(",")},status,created_at,updated_at) VALUES(?,${contentFields.map(() => "?").join(",")},'active',?,?)`,
        )
        .run(
          created,
          ...contentFields.map((field) => parsed[field] ?? null),
          now,
          now,
        );
      if (idempotencyKey)
        this.journal.receipt(
          createOperation,
          idempotencyKey,
          parsed,
          "part",
          created,
        );
      return created;
    })();
    return this.get(id);
  }

  get(id: string): PartWithTrailheads {
    return { ...this.find(id), trailheads: this.trailheads(id) };
  }

  list(includeArchived = false, limit = 50, cursor?: string): Page<Part> {
    const offset = cursor
      ? Number(Buffer.from(cursor, "base64url").toString())
      : 0;
    const bounded = Math.min(limit, 100);
    const rows = this.db
      .prepare(
        `SELECT * FROM parts ${includeArchived ? "" : "WHERE status='active'"} ORDER BY name IS NULL,name,id LIMIT ? OFFSET ?`,
      )
      .all(bounded + 1, offset) as Part[];
    return {
      items: rows.slice(0, bounded),
      next_cursor:
        rows.length > bounded
          ? Buffer.from(String(offset + bounded)).toString("base64url")
          : null,
    };
  }

  update(id: string, input: unknown): PartWithTrailheads {
    const patch = parseInput(partPatch, input);
    const fields = Object.keys(patch);
    this.db.transaction(() => {
      const current = this.find(id) as unknown as Row;
      const next: Row = {
        ...current,
        ...patch,
        updated_at: this.journal.now(),
      };
      this.db
        .prepare(
          `UPDATE parts SET ${fields.map((field) => `${field}=?`).join(",")},updated_at=? WHERE id=?`,
        )
        .run(...fields.map((field) => next[field]), next.updated_at, id);
      this.journal.revise("part", id, fields, current, next);
    })();
    return this.get(id);
  }

  delete(id: string): { id: string; deleted: true } {
    this.find(id);
    this.db.transaction(() => {
      this.db
        .prepare(
          "DELETE FROM revisions WHERE entity_type='part' AND entity_id=?",
        )
        .run(id);
      this.db.prepare("DELETE FROM parts WHERE id=?").run(id);
    })();
    return { id, deleted: true };
  }

  /** Mark a disturbance as a trailhead to a part, or change the link's note. */
  link(
    disturbanceId: string,
    partId: string,
    note: string | null = null,
  ): PartWithTrailheads {
    this.journal.requireDisturbance(disturbanceId);
    this.find(partId);
    this.db
      .prepare(
        "INSERT INTO disturbance_parts(disturbance_id,part_id,note,created_at) VALUES(?,?,?,?) ON CONFLICT(disturbance_id,part_id) DO UPDATE SET note=excluded.note",
      )
      .run(disturbanceId, partId, note, this.journal.now());
    return this.get(partId);
  }

  unlink(disturbanceId: string, partId: string): void {
    const { changes } = this.db
      .prepare(
        "DELETE FROM disturbance_parts WHERE disturbance_id=? AND part_id=?",
      )
      .run(disturbanceId, partId);
    if (!changes)
      throw new DomainError("NO_MATCH", "That trailhead link does not exist");
  }

  private find(id: string): Part {
    const row = this.db.prepare("SELECT * FROM parts WHERE id=?").get(id) as
      Part | undefined;
    if (!row) throw new DomainError("NOT_FOUND", "Part not found");
    return row;
  }

  private trailheads(id: string): Trailhead[] {
    return this.db
      .prepare(
        "SELECT d.id disturbance_id,COALESCE(d.title,substr(d.raw_note,1,80)) title,d.occurred_at,t.note FROM disturbance_parts t JOIN disturbances d ON d.id=t.disturbance_id WHERE t.part_id=? ORDER BY d.occurred_at DESC,d.id LIMIT ?",
      )
      .all(id, recentTrailheads) as Trailhead[];
  }
}
