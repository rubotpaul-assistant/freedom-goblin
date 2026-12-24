import { randomUUID } from "node:crypto";
import type { Sqlite } from "./database.js";
import {
  DomainError,
  parseInput,
  partCreate,
  partNames,
  partPatch,
  type Page,
  type Part,
  type PartWithTrailheads,
  type Trailhead,
} from "./domain.js";
import { inviteName, sameName, type NameInvitation } from "./naming.js";

type Row = Record<string, unknown>;

/** Turn a stored row into a part. */
export function partFromRow(row: Row): Part {
  return {
    ...(row as unknown as Part),
    declined_names: JSON.parse(String(row.declined_names)) as string[],
  };
}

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
  /** Whether this person wants guesses when a part is named. */
  offersNames(): boolean;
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
      .all(bounded + 1, offset) as Row[];
    return {
      items: rows.slice(0, bounded).map(partFromRow),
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
      if (patch.name) this.forgetDeclined(id, patch.name);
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

  /** The parts a disturbance has led to. */
  behind(disturbanceId: string): Array<Pick<Part, "id" | "name">> {
    return this.db
      .prepare(
        "SELECT p.id,p.name FROM disturbance_parts t JOIN parts p ON p.id=t.part_id WHERE t.disturbance_id=? ORDER BY t.created_at,p.id",
      )
      .all(disturbanceId) as Array<Pick<Part, "id" | "name">>;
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

  isExile(id: string): boolean {
    return this.find(id).role === "exile";
  }

  /** Mark a trailhead found in a reflection, keeping any note it has. */
  markTrailhead(disturbanceId: string, partId: string): void {
    this.find(partId);
    this.db
      .prepare(
        "INSERT OR IGNORE INTO disturbance_parts(disturbance_id,part_id,note,created_at) VALUES(?,?,NULL,?)",
      )
      .run(disturbanceId, partId, this.journal.now());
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

  /** The words to invite a name for a part. Saves nothing. */
  inviteName(id: string, guesses?: string[]): NameInvitation {
    const part = this.find(id);
    const others = this.db
      .prepare(
        "SELECT * FROM parts WHERE id<>? AND status='active' ORDER BY name,id",
      )
      .all(id) as Row[];
    return inviteName(part, others.map(partFromRow), {
      guesses,
      mayGuess: this.journal.offersNames(),
    });
  }

  /** Remember name guesses the person turned down. */
  declineNames(id: string, input: unknown): PartWithTrailheads {
    const names = parseInput(partNames, input);
    this.db.transaction(() => {
      const kept = new Map(
        [...this.find(id).declined_names, ...names].map((name) => [
          sameName(name),
          name,
        ]),
      );
      this.saveDeclined(id, [...kept.values()]);
    })();
    return this.get(id);
  }

  /** A name the person has now chosen is no longer a declined one. */
  private forgetDeclined(id: string, chosen: string): void {
    this.saveDeclined(
      id,
      this.find(id).declined_names.filter(
        (name) => sameName(name) !== sameName(chosen),
      ),
    );
  }

  private saveDeclined(id: string, names: string[]): void {
    this.db
      .prepare("UPDATE parts SET declined_names=?,updated_at=? WHERE id=?")
      .run(JSON.stringify(names), this.journal.now(), id);
  }

  private find(id: string): Part {
    const row = this.db.prepare("SELECT * FROM parts WHERE id=?").get(id) as
      Row | undefined;
    if (!row) throw new DomainError("NOT_FOUND", "Part not found");
    return partFromRow(row);
  }

  private trailheads(id: string): Trailhead[] {
    return this.db
      .prepare(
        "SELECT d.id disturbance_id,COALESCE(d.title,substr(d.raw_note,1,80)) title,d.occurred_at,t.note FROM disturbance_parts t JOIN disturbances d ON d.id=t.disturbance_id WHERE t.part_id=? ORDER BY d.occurred_at DESC,d.id LIMIT ?",
      )
      .all(id, recentTrailheads) as Trailhead[];
  }
}
