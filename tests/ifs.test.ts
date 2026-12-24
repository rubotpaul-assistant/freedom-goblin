import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import { DomainError, type Preferences, type Session } from "../src/domain.js";
import { guideFor, ifsPrompt } from "../src/ifs-guide.js";
import {
  exileCaution,
  partsWorkNotice,
  reflectionSteps,
  stepsFor,
  whenToSeeATherapist,
} from "../src/reflection.js";
import { FreedomService } from "../src/service.js";

let db: Sqlite;
let service: FreedomService;
let prefs: Preferences;
beforeEach(() => {
  db = openDatabase(":memory:");
  service = new FreedomService(db, mkdtempSync(join(tmpdir(), "freedom-ifs-")));
  prefs = service.preferences.get();
});
const capture = (key = "one") =>
  service.createDisturbance({ raw_note: "Missed the bus" }, key).record;
const startIfs = (id: string, key?: string): Session =>
  service.startSession(id, key, { framework: "ifs", partsWorkReviewed: true });

describe("an IFS reflection", () => {
  it("walks from arriving to closing and says it is not therapy", () => {
    const session = startIfs(capture().id);

    expect(session.framework).toBe("ifs");
    expect(session.steps.map((step) => step.name)).toEqual([
      "Arrive",
      "Find",
      "Meet",
      "Feel toward",
      "Befriend",
      "Fears",
      "Permission",
      "Close",
    ]);
    expect(session.answers).toEqual(Array(8).fill(null));
    expect(session.part_id).toBeNull();
    expect(session.notice).toBe(partsWorkNotice);
    expect(session.notice).toContain("It isn't therapy");
  });

  it("asks for the therapist list to be read before the first one only", () => {
    const first = capture();
    const start = () =>
      service.startSession(first.id, undefined, { framework: "ifs" });

    expect(start).toThrow(DomainError);
    for (const line of whenToSeeATherapist) expect(start).toThrow(line);
    expect(service.getDisturbance(first.id).status).toBe("inbox");

    startIfs(first.id);
    const second = service.startSession(capture("two").id, undefined, {
      framework: "ifs",
    });
    expect(second.framework).toBe("ifs");
  });

  it("stays AWARE unless IFS is asked for", () => {
    const session = service.startSession(capture().id);

    expect(session).toMatchObject({ framework: "aware", notice: null });
    expect(session.steps).toBe(reflectionSteps.aware);
  });

  it("resumes an open draft and refuses to swap its framework", () => {
    const item = capture();
    const draft = startIfs(item.id, "start");

    expect(service.startSession(item.id).id).toBe(draft.id);
    expect(startIfs(item.id, "start").id).toBe(draft.id);
    expect(() =>
      service.startSession(item.id, undefined, { framework: "aware" }),
    ).toThrow(
      "This disturbance already has an open IFS reflection. Resume it, or set it aside before starting an AWARE one.",
    );
    expect(() => service.startSession(item.id, "start")).toThrow(
      "already used with different input",
    );

    service.finishSession(draft.id, "abandoned");
    expect(
      service.startSession(item.id, undefined, { framework: "aware" })
        .framework,
    ).toBe("aware");
  });

  it("marks the disturbance as a trailhead when a part is met", () => {
    const item = capture();
    const session = startIfs(item.id);
    const angry = service.parts.create({ name: "The Boss" });
    const planner = service.parts.create({ name: "The Planner" });
    service.parts.link(item.id, planner.id, "known already");

    service.updateSession(session.id, { part_id: angry.id });
    const updated = service.updateSession(session.id, {
      part_id: planner.id,
      current_step: 4,
    });

    expect(updated.part_id).toBe(planner.id);
    expect(service.parts.get(angry.id).trailheads).toHaveLength(1);
    expect(service.parts.get(planner.id).trailheads[0]?.note).toBe(
      "known already",
    );
    expect(
      service.updateSession(session.id, { part_id: null }).part_id,
    ).toBeNull();
  });

  it("warns wherever the reflection is read while its part is an exile", () => {
    const session = startIfs(capture().id);
    const part = service.parts.create({ job: "hides", role: "exile" });

    const warned = service.updateSession(session.id, { part_id: part.id });
    expect(warned.caution).toBe(exileCaution);
    expect(service.getSession(session.id).caution).toBe(exileCaution);
    expect(service.listSessions().items[0]?.caution).toBe(exileCaution);

    service.parts.update(part.id, { role: "manager" });
    expect(service.getSession(session.id).caution).toBeNull();
  });

  it("keeps the reflection when its part is deleted", () => {
    const session = startIfs(capture().id);
    const part = service.parts.create({ name: "The Planner" });
    service.updateSession(session.id, {
      part_id: part.id,
      answers: ["calm", ...Array(7).fill(null)],
    });

    service.parts.delete(part.id);

    expect(service.getSession(session.id)).toMatchObject({
      part_id: null,
      answers: ["calm", ...Array(7).fill(null)],
    });
  });

  it("rejects parts that don't exist or don't belong in the framework", () => {
    const part = service.parts.create({ name: "The Planner" });
    const ifs = startIfs(capture().id);
    const aware = service.startSession(capture("two").id);

    expect(() =>
      service.updateSession(ifs.id, {
        part_id: "00000000-0000-4000-8000-000000000000",
      }),
    ).toThrow("Part not found");
    expect(() => service.updateSession(aware.id, { part_id: part.id })).toThrow(
      "Only an IFS reflection can hold a part",
    );
    expect(() => service.updateSession(ifs.id, { current_step: 9 })).toThrow(
      DomainError,
    );
    expect(service.parts.get(part.id).trailheads).toEqual([]);
  });

  it("upgrades a journal whose reflections had no part", () => {
    const item = capture();
    const before = service.startSession(item.id);
    db.exec(
      "ALTER TABLE sessions DROP COLUMN part_id; DELETE FROM migrations WHERE version=5",
    );
    const file = join(mkdtempSync(join(tmpdir(), "freedom-old-")), "a.sqlite");
    db.prepare("VACUUM INTO ?").run(file);

    const upgraded = new FreedomService(
      openDatabase(file),
      mkdtempSync(join(tmpdir(), "freedom-new-")),
    );

    expect(upgraded.getSession(before.id)).toEqual(before);
  });

  it("reads an unknown stored framework as AWARE", () => {
    expect(stepsFor("someday")).toBe(reflectionSteps.aware);
    expect(stepsFor("toString")).toBe(reflectionSteps.aware);
  });
});

describe("the guide for whoever runs it", () => {
  it("sends the whole prompt at the start and one step after that", () => {
    const session = startIfs(capture().id);

    const start = guideFor(session, prefs, true)!;
    const later = guideFor({ ...session, current_step: 7 }, prefs, false)!;

    expect(start.prompt).toBe(ifsPrompt);
    expect(start.current_step.step).toBe("Arrive");
    expect(later).not.toHaveProperty("prompt");
    expect(later.current_step.step).toBe("Permission");
  });

  it("has notes for every step, in order", () => {
    const session = startIfs(capture().id);

    const names = session.steps.map(
      (_, index) =>
        guideFor({ ...session, current_step: index + 1 }, prefs, false)!
          .current_step.step,
    );

    expect(names).toEqual(session.steps.map((step) => step.name));
  });

  it("has nothing to add to other frameworks", () => {
    expect(
      guideFor(service.startSession(capture().id), prefs, true),
    ).toBeNull();
  });

  it("keeps the limits that make this safe to offer", () => {
    for (const limit of [
      "You are not a therapist",
      "this reflection ends at asking permission",
      "Never look for an exile",
      "An image is not a recording",
      "local emergency number, a crisis line",
      "don't run the session",
      "Never supply what it feels",
    ])
      expect(ifsPrompt).toContain(limit);
    expect(ifsPrompt.length).toBeLessThan(8_000);
  });
});
