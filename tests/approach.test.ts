import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/database.js";
import { DomainError } from "../src/domain.js";
import { guideFor } from "../src/ifs-guide.js";
import { whenToSeeATherapist } from "../src/reflection.js";
import { FreedomService } from "../src/service.js";

let service: FreedomService;
beforeEach(() => {
  service = new FreedomService(
    openDatabase(":memory:"),
    mkdtempSync(join(tmpdir(), "freedom-approach-")),
  );
});
const capture = (intensity: number | null = 2, key = "one") =>
  service.createDisturbance({ raw_note: "Missed the bus", intensity }, key)
    .record.id;
const startIfs = (id: string) =>
  service.startSession(id, undefined, {
    framework: "ifs",
    partsWorkReviewed: true,
  });

describe("preferences", () => {
  it("start open and change one at a time", () => {
    expect(service.preferences.get()).toEqual({
      approach: "ask",
      naming: "offer",
      parts_show_up_as: null,
      notes: null,
      updated_at: null,
    });

    service.preferences.update({ approach: "ifs", notes: "Go slowly" });
    const updated = service.preferences.update({ parts_show_up_as: "body" });

    expect(updated).toMatchObject({
      approach: "ifs",
      naming: "offer",
      parts_show_up_as: "body",
      notes: "Go slowly",
    });
    expect(updated.updated_at).toMatch(/Z$/);
  });

  it("reject anything they don't recognize", () => {
    for (const patch of [
      {},
      { approach: "legacy_six" },
      { naming: null },
      { diagnosis: "x" },
      { notes: "x".repeat(2_001) },
    ])
      expect(() => service.preferences.update(patch)).toThrow(DomainError);
    expect(service.preferences.get().updated_at).toBeNull();
  });

  it("are exported and deleted with everything else", () => {
    service.preferences.update({ approach: "aware" });

    expect(service.exportRecords("json")).toMatchObject({
      preferences: { approach: "aware" },
    });
    expect(service.exportRecords("csv")).toMatchObject({
      "preferences.csv": expect.stringContaining("aware"),
    });
    service.deleteAllData("DELETE_ALL_USER_DATA");
    expect(service.preferences.get().approach).toBe("ask");
  });

  it("decide the framework when none is asked for", () => {
    const id = capture();
    service.preferences.update({ approach: "ifs" });

    expect(() => service.startSession(id)).toThrow("share this list");
    startIfs(id);
    expect(service.startSession(capture(1, "two")).framework).toBe("ifs");
    service.preferences.update({ approach: "aware" });
    expect(service.startSession(capture(1, "three")).framework).toBe("aware");
  });

  it("reach whoever runs an IFS reflection", () => {
    const session = startIfs(capture());
    const preferences = service.preferences.update({
      parts_show_up_as: "voice",
      notes: "Short questions",
    });

    expect(guideFor(session, preferences, false)!.preferences).toEqual({
      naming: "offer",
      parts_show_up_as: "voice",
      notes: "Short questions",
    });
  });
});

describe("suggesting an approach", () => {
  const suggestion = (
    id: string,
    moment?: Parameters<FreedomService["suggestApproach"]>[1],
  ) => service.suggestApproach(id, moment).suggestion;

  it("asks when nothing points either way", () => {
    const id = capture();

    expect(service.suggestApproach(id)).toMatchObject({
      suggestion: "ask",
      caution: null,
      open_reflection: null,
      linked_parts: [],
      options: [{ framework: "aware" }, { framework: "ifs" }],
      read_before_first_ifs: whenToSeeATherapist,
    });
  });

  it("follows the saved preference", () => {
    const id = capture();
    for (const approach of ["aware", "ifs"] as const) {
      service.preferences.update({ approach });
      expect(suggestion(id)).toBe(approach);
    }
  });

  it("lets what they ask for now outweigh the preference", () => {
    const id = capture();
    service.preferences.update({ approach: "aware" });

    expect(suggestion(id, { wants: "ifs" })).toBe("ifs");
  });

  it("pauses for overwhelm before anything else", () => {
    const id = capture();
    startIfs(id);
    service.preferences.update({ approach: "ifs" });

    expect(
      suggestion(id, {
        overwhelmed: true,
        wants: "ifs",
        notices_a_part: true,
      }),
    ).toBe("pause");
  });

  it("notices a part in the conversation or behind the disturbance", () => {
    const id = capture();
    expect(suggestion(id, { notices_a_part: true })).toBe("ifs");

    const part = service.parts.create({ name: "The Planner" });
    service.parts.link(id, part.id);

    expect(service.suggestApproach(id)).toMatchObject({
      suggestion: "ifs",
      because: "This disturbance is already a trailhead to a part they know.",
      linked_parts: [{ id: part.id, name: "The Planner" }],
    });
    service.preferences.update({ approach: "aware" });
    expect(suggestion(id, { notices_a_part: true })).toBe("aware");
  });

  it("resumes an open reflection unless they want the other one", () => {
    const id = capture();
    const open = startIfs(id);

    expect(service.suggestApproach(id)).toMatchObject({
      suggestion: "resume",
      because: "There is already an open IFS reflection here.",
      open_reflection: { id: open.id, framework: "ifs" },
      read_before_first_ifs: null,
    });
    expect(suggestion(id, { wants: "ifs" })).toBe("resume");
    expect(service.suggestApproach(id, { wants: "aware" })).toMatchObject({
      suggestion: "aware",
      because: expect.stringContaining("set that aside first"),
    });
  });

  it("never steers the strongest moments into parts work", () => {
    const id = capture(4);
    expect(suggestion(id)).toBe("ask");
    expect(suggestion(id, { notices_a_part: true })).toBe("ask");
    service.preferences.update({ approach: "ifs" });
    expect(service.suggestApproach(id).because).toContain("smaller moment");
    expect(suggestion(capture(3, "three"))).toBe("ifs");

    const wanted = service.suggestApproach(id, { wants: "ifs" });
    expect(wanted.suggestion).toBe("ifs");
    expect(wanted.caution).toContain("something milder");
    service.preferences.update({ approach: "aware" });
    expect(suggestion(id)).toBe("aware");
    expect(service.suggestApproach(id, { wants: "aware" }).caution).toBeNull();
  });

  it("stores nothing about the moment", () => {
    const id = capture();
    const before = service.exportRecords("json");
    service.suggestApproach(id, { overwhelmed: true, wants: "ifs" });
    expect(service.exportRecords("json")).toEqual(before);
    expect(() =>
      service.suggestApproach("00000000-0000-4000-8000-000000000000"),
    ).toThrow("Disturbance not found");
  });
});
