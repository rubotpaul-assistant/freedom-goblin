import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import { DomainError } from "../src/domain.js";
import { FreedomService } from "../src/service.js";

describe("parts", () => {
  let dir: string, db: Sqlite, service: FreedomService;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "freedom-parts-"));
    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir);
  });
  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const missedBus = (key: string, occurred_at: string) =>
    service.createDisturbance({ raw_note: "Missed the bus", occurred_at }, key)
      .record;
  const missing = "00000000-0000-4000-8000-000000000000";

  it("saves a part that has no name yet", () => {
    const part = service.parts.create({ body_location: "tight jaw" });

    expect(part).toMatchObject({
      name: null,
      role: null,
      body_location: "tight jaw",
      status: "active",
      trailheads: [],
    });
  });

  it("asks for something to remember a part by", () => {
    expect(() => service.parts.create({})).toThrow(
      "Describe the part in at least one field; a name can wait",
    );
    expect(() => service.parts.create({ name: null })).toThrow(DomainError);
  });

  it("rejects unknown fields, roles and empty names", () => {
    const part = service.parts.create({ name: "The Planner" });

    for (const patch of [
      {},
      { name: "  " },
      { role: "villain" },
      { diagnosis: "x" },
      { status: "gone" },
    ])
      expect(() => service.parts.update(part.id, patch)).toThrow(DomainError);
    expect(service.parts.get(part.id).name).toBe("The Planner");
  });

  it("replays a retried create and refuses a reused key", () => {
    const first = service.parts.create({ name: "The Planner" }, "key");

    expect(service.parts.create({ name: "The Planner" }, "key").id).toBe(
      first.id,
    );
    expect(() => service.parts.create({ name: "Other" }, "key")).toThrow(
      "already used with different input",
    );
    expect(service.parts.list().items).toHaveLength(1);
  });

  it("lists named parts first and hides archived ones", () => {
    const unnamed = service.parts.create({ job: "keeps watch" });
    const planner = service.parts.create({ name: "The Planner" });
    const critic = service.parts.create({ name: "Critic" });
    const names = (all = false) =>
      service.parts.list(all).items.map((part) => part.name);

    expect(names()).toEqual(["Critic", "The Planner", null]);
    service.parts.update(critic.id, { status: "archived" });
    expect(names()).toEqual(["The Planner", null]);
    expect(names(true)).toEqual(["Critic", "The Planner", null]);

    const page = service.parts.list(false, 1);
    expect(page.items[0]?.id).toBe(planner.id);
    expect(service.parts.list(false, 1, page.next_cursor!).items[0]?.id).toBe(
      unnamed.id,
    );
  });

  it("keeps earlier wording as a revision until the field is cleared", () => {
    const part = service.parts.create({ job: "keeps watch" });
    const priors = () =>
      (
        db
          .prepare(
            "SELECT prior_values FROM revisions WHERE entity_type='part'",
          )
          .all() as Array<{ prior_values: string }>
      ).map((row) => row.prior_values);

    service.parts.update(part.id, { job: "keeps me on time" });
    expect(priors().join()).toContain("keeps watch");
    service.parts.update(part.id, { job: null });
    expect(priors().join()).not.toContain("keeps");
  });

  it("links trailheads, newest first, and filters disturbances by part", () => {
    const part = service.parts.create({ name: "The Planner" });
    const older = missedBus("a", "2026-12-01T10:00:00Z");
    const newer = missedBus("b", "2026-12-02T10:00:00Z");
    missedBus("c", "2026-12-03T10:00:00Z");

    service.parts.link(older.id, part.id);
    service.parts.link(newer.id, part.id, "same jaw");
    const linked = service.parts.link(older.id, part.id, "first time");

    expect(linked.trailheads).toEqual([
      {
        disturbance_id: newer.id,
        title: "Missed the bus",
        occurred_at: newer.occurred_at,
        note: "same jaw",
      },
      {
        disturbance_id: older.id,
        title: "Missed the bus",
        occurred_at: older.occurred_at,
        note: "first time",
      },
    ]);
    expect(
      service.listDisturbances({ part_id: part.id }).items.map((x) => x.id),
    ).toEqual([older.id, newer.id]);
    service.parts.unlink(older.id, part.id);
    expect(service.parts.get(part.id).trailheads).toHaveLength(1);
    expect(() => service.parts.unlink(older.id, part.id)).toThrow(
      "That trailhead link does not exist",
    );
  });

  it("refuses links to records that do not exist", () => {
    const part = service.parts.create({ name: "The Planner" });
    const item = missedBus("a", "2026-12-01T10:00:00Z");

    expect(() => service.parts.link(missing, part.id)).toThrow(
      "Disturbance not found",
    );
    expect(() => service.parts.link(item.id, missing)).toThrow(
      "Part not found",
    );
  });

  it("deletes a part and its history but never the disturbance", () => {
    const part = service.parts.create({ name: "The Planner" });
    const item = missedBus("a", "2026-12-01T10:00:00Z");
    service.parts.link(item.id, part.id);
    service.parts.update(part.id, { name: "Planner" });

    expect(service.parts.delete(part.id)).toEqual({
      id: part.id,
      deleted: true,
    });

    expect(() => service.parts.get(part.id)).toThrow("Part not found");
    expect(service.getDisturbance(item.id).id).toBe(item.id);
    expect(db.prepare("SELECT * FROM revisions").all()).toEqual([]);
  });

  it("exports parts and trailheads and removes them on full deletion", () => {
    const part = service.parts.create({ name: "The Planner" });
    const item = missedBus("a", "2026-12-01T10:00:00Z");
    service.parts.link(item.id, part.id);

    expect(service.exportRecords("json")).toMatchObject({
      parts: [{ id: part.id, name: "The Planner" }],
      relationships: {
        disturbance_parts: [{ disturbance_id: item.id, part_id: part.id }],
      },
    });
    expect(service.exportRecords("csv")).toMatchObject({
      "parts.csv": expect.stringContaining("The Planner"),
      "disturbance_parts.csv": expect.stringContaining(part.id),
    });
    service.deleteAllData("DELETE_ALL_USER_DATA");
    expect(service.parts.list(true).items).toEqual([]);
  });

  it("adds parts to a journal saved before they existed", () => {
    const item = missedBus("a", "2026-12-01T10:00:00Z");
    db.exec(
      "DROP TABLE disturbance_parts; DROP TABLE parts; DELETE FROM migrations WHERE version=3",
    );
    db.close();

    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir);

    expect(service.getDisturbance(item.id)).toEqual(item);
    expect(service.parts.create({ name: "The Planner" }).name).toBe(
      "The Planner",
    );
  });
});
