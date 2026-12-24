import Database from "better-sqlite3";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Sqlite = Database.Database;

export function openDatabase(filename: string): Sqlite {
  if (filename !== ":memory:") {
    const dataDirectory = dirname(filename);
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    chmodSync(dataDirectory, 0o700);
  }
  const db = new Database(filename);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS disturbances(id TEXT PRIMARY KEY,title TEXT,raw_note TEXT,occurred_at TEXT NOT NULL,intensity INTEGER,context_tags TEXT NOT NULL,status TEXT NOT NULL,archived_from TEXT,snoozed_until TEXT,what_happened TEXT,sensations TEXT,emotions TEXT,judgments TEXT,resistance TEXT,desired_outcome TEXT,people_context TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS patterns(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT,common_triggers TEXT,protective_purpose TEXT,notes TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS qualities(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT,embodiment_cues TEXT,practices TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,disturbance_id TEXT NOT NULL REFERENCES disturbances(id) ON DELETE CASCADE,started_at TEXT NOT NULL,completed_at TEXT,current_step INTEGER NOT NULL,answers TEXT NOT NULL,desired_action TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS one_draft_per_disturbance ON sessions(disturbance_id) WHERE status='draft';
    CREATE TABLE IF NOT EXISTS disturbance_patterns(disturbance_id TEXT NOT NULL REFERENCES disturbances(id) ON DELETE CASCADE,pattern_id TEXT NOT NULL REFERENCES patterns(id) ON DELETE CASCADE,note TEXT,linked_by_user INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,PRIMARY KEY(disturbance_id,pattern_id));
    CREATE TABLE IF NOT EXISTS session_qualities(session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,quality_id TEXT NOT NULL REFERENCES qualities(id) ON DELETE CASCADE,note TEXT,created_at TEXT NOT NULL,PRIMARY KEY(session_id,quality_id));
    CREATE TABLE IF NOT EXISTS pattern_qualities(pattern_id TEXT NOT NULL REFERENCES patterns(id) ON DELETE CASCADE,quality_id TEXT NOT NULL REFERENCES qualities(id) ON DELETE CASCADE,note TEXT,created_at TEXT NOT NULL,PRIMARY KEY(pattern_id,quality_id));
    CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY,disturbance_id TEXT NOT NULL REFERENCES disturbances(id) ON DELETE CASCADE,kind TEXT NOT NULL,label TEXT NOT NULL,url TEXT,filename TEXT,media_type TEXT,size INTEGER,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS revisions(id TEXT PRIMARY KEY,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,changed_at TEXT NOT NULL,changed_fields TEXT NOT NULL,prior_values TEXT);
    CREATE TABLE IF NOT EXISTS idempotency(operation TEXT NOT NULL,key TEXT NOT NULL,payload_hash TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,PRIMARY KEY(operation,key));
    INSERT OR IGNORE INTO migrations(version) VALUES(1);
  `);
  addReflectionFramework(db);
  addParts(db);
  addDeclinedNames(db);
  addSessionPart(db);
  addPreferences(db);
  return db;
}

function hasColumn(db: Sqlite, table: string, name: string): boolean {
  const columns = db.pragma(`table_info(${table})`) as Array<{ name: string }>;
  return columns.some((column) => column.name === name);
}

/**
 * Migration 2: record which reflection framework each session follows.
 *
 * Sessions saved before AWARE keep the six earlier questions, so the column
 * defaults to `legacy_six`; new sessions write `aware` explicitly.
 */
function addReflectionFramework(db: Sqlite): void {
  if (!hasColumn(db, "sessions", "framework"))
    db.exec(
      "ALTER TABLE sessions ADD COLUMN framework TEXT NOT NULL DEFAULT 'legacy_six'",
    );
  db.exec("INSERT OR IGNORE INTO migrations(version) VALUES(2)");
}

/** Migration 3: a library of parts, and the disturbances that led to them. */
function addParts(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS parts(id TEXT PRIMARY KEY,name TEXT,role TEXT,description TEXT,body_location TEXT,looks_like TEXT,job TEXT,fears TEXT,wants_known TEXT,notes TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS disturbance_parts(disturbance_id TEXT NOT NULL REFERENCES disturbances(id) ON DELETE CASCADE,part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,note TEXT,created_at TEXT NOT NULL,PRIMARY KEY(disturbance_id,part_id));
    INSERT OR IGNORE INTO migrations(version) VALUES(3);
  `);
}

/** Migration 4: remember the name guesses a person has turned down. */
function addDeclinedNames(db: Sqlite): void {
  if (!hasColumn(db, "parts", "declined_names"))
    db.exec(
      "ALTER TABLE parts ADD COLUMN declined_names TEXT NOT NULL DEFAULT '[]'",
    );
  db.exec("INSERT OR IGNORE INTO migrations(version) VALUES(4)");
}

/** Migration 5: the part an IFS reflection got to know. */
function addSessionPart(db: Sqlite): void {
  if (!hasColumn(db, "sessions", "part_id"))
    db.exec(
      "ALTER TABLE sessions ADD COLUMN part_id TEXT REFERENCES parts(id) ON DELETE SET NULL",
    );
  db.exec("INSERT OR IGNORE INTO migrations(version) VALUES(5)");
}

/** Migration 6: one row of preferences per journal. */
function addPreferences(db: Sqlite): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS preferences(id INTEGER PRIMARY KEY CHECK(id=1),approach TEXT NOT NULL,naming TEXT NOT NULL,parts_show_up_as TEXT,notes TEXT,updated_at TEXT NOT NULL);
    INSERT OR IGNORE INTO migrations(version) VALUES(6);
  `);
}
