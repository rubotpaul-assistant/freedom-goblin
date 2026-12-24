import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/database.js";
import { namingGuidance, sameName } from "../src/naming.js";
import { FreedomService } from "../src/service.js";

describe("inviting a part's name", () => {
  let service: FreedomService;
  let id: string;
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "freedom-names-"));
    service = new FreedomService(openDatabase(":memory:"), dir);
    id = service.parts.create({ job: "keeps me on time" }).id;
  });

  it("asks openly first and accepts no name", () => {
    const invitation = service.parts.inviteName(id);

    expect(invitation).toMatchObject({
      part_id: id,
      current_name: null,
      offers: [],
      left_out: [],
      known_parts: [],
      guidance: namingGuidance,
    });
    expect(invitation.say_first).toContain("would like to be called?");
    expect(invitation.say_if_nothing_comes).toBe(
      "That's fine. It can also stay unnamed for now.",
    );
  });

  it("offers guesses tentatively, only after the open question", () => {
    const { say_first, say_if_nothing_comes } = service.parts.inviteName(id, [
      "The Timekeeper",
      " Night Watch ",
      "Clock",
    ]);

    expect(say_first).not.toContain("Timekeeper");
    expect(say_if_nothing_comes).toContain(
      "any of them can be wrong: “The Timekeeper”, “Night Watch” or “Clock”.",
    );
    expect(say_if_nothing_comes).toContain("stay unnamed");
  });

  it("leaves out declined, taken, repeated and role names, and says why", () => {
    const other = service.parts.create({ name: "The Critic" });
    service.parts.create({ job: "still unnamed" });
    service.parts.declineNames(id, ["The Boss"]);

    const first = service.parts.inviteName(id, ["boss!", "my critic", "Clock"]);
    const second = service.parts.inviteName(id, ["Firefighter", "", "clock"]);

    expect(first.offers).toEqual(["Clock"]);
    expect(first.left_out).toEqual([
      { name: "boss!", reason: "They turned it down before." },
      {
        name: "my critic",
        reason:
          "Another part has this name. Ask whether they are the same part.",
      },
    ]);
    expect(first.known_parts).toEqual([{ id: other.id, name: "The Critic" }]);
    expect(second.offers).toEqual(["clock"]);
    expect(second.left_out.map((x) => x.name)).toEqual(["Firefighter", ""]);
  });

  it("checks whether a name the part already has still fits", () => {
    service.parts.update(id, { name: "The Timekeeper" });

    const invitation = service.parts.inviteName(id, ["Timekeeper", "", " "]);

    expect(invitation.say_first).toContain("“The Timekeeper”. Does that still");
    expect(invitation.offers).toEqual([]);
  });

  it("asks without guesses when that is what they prefer", () => {
    service.preferences.update({ naming: "open" });

    expect(service.parts.inviteName(id, ["Clock"])).toMatchObject({
      offers: [],
      left_out: [
        { name: "Clock", reason: "They prefer to be asked without guesses." },
      ],
      say_if_nothing_comes: "That's fine. It can also stay unnamed for now.",
    });
  });

  it("saves nothing when it invites", () => {
    const before = service.parts.get(id);
    service.parts.inviteName(id, ["Clock"]);
    expect(service.parts.get(id)).toEqual(before);
  });

  it("remembers declined guesses once and forgets one that is chosen", () => {
    service.parts.declineNames(id, ["The Boss", "Clock"]);
    expect(service.parts.declineNames(id, ["the boss"]).declined_names).toEqual(
      ["the boss", "Clock"],
    );

    const named = service.parts.update(id, { name: "Boss" });

    expect(named).toMatchObject({ name: "Boss", declined_names: ["Clock"] });
    expect(service.exportRecords("json")).toMatchObject({
      parts: [{ declined_names: ["Clock"] }],
    });
    expect(() => service.parts.declineNames(id, [""])).toThrow();
  });

  it("compares names beyond Latin letters", () => {
    expect(sameName("  The Élan-Vital ")).toBe("élanvital");
    expect(sameName("守護者")).not.toBe(sameName("批評家"));
  });
});
