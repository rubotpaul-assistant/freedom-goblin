import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import type { History } from "../src/history.js";
import { createMcpServer } from "../src/mcp.js";
import { FreedomService } from "../src/service.js";

let dir: string, db: Sqlite, service: FreedomService, client: Client, now: Date;
let made: number;

const connect = async (journal: FreedomService) => {
  const reader = new Client({ name: "history-test", version: "1.0.0" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await createMcpServer(journal).connect(far);
  await reader.connect(near);
  return reader;
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "freedom-history-"));
  db = openDatabase(join(dir, "app.sqlite"));
  now = new Date("2026-12-08T20:00:00.000Z");
  made = 0;
  service = new FreedomService(db, dir, () => now);
  client = await connect(service);
});

afterEach(async () => {
  await client.close();
  db.close();
  await rm(dir, { recursive: true, force: true });
});

/** Run a step at a given moment. */
function at<T>(when: string, step: () => T): T {
  now = new Date(when);
  return step();
}

/** Note a made-up moment that happened long before anything else here. */
function note(title: string | null): string {
  made += 1;
  return service.createDisturbance(
    {
      title,
      raw_note: "made-up note",
      occurred_at: "2024-01-01T12:00:00.000Z",
    },
    `note-${made}`,
  ).record.id;
}

function integrate(id: string): string {
  const session = service.startSession(id);
  service.finishSession(session.id, "completed", true);
  return id;
}

const call = (reader = client) =>
  reader.callTool({ name: "freedom_show_history", arguments: {} });
const moments = async () => {
  const history = (await call()).structuredContent as History;
  return history.moments.map(({ title, at: when }) => [title, when]);
};

it("lists integrated and closed moments by when that happened", async () => {
  at("2026-10-01T09:00:00Z", () => note("Still open"));
  at("2026-11-02T09:00:00Z", () => integrate(note("Worked through")));
  at("2026-12-01T09:00:00Z", () => service.close(note("Let go")));
  at("2026-11-20T09:00:00Z", () => {
    const id = note("Let go halfway");
    service.startSession(id);
    service.close(id);
  });
  at("2026-12-02T09:00:00Z", () =>
    service.transition(note("Only put away"), "archived"),
  );
  now = new Date("2026-12-08T20:00:00Z");

  const result = await call();

  expect(result.isError).toBeFalsy();
  // Titles stay out of the text, which any chat could show.
  expect(result.content).toEqual([
    { type: "text", text: "History for the dashboard page." },
  ]);
  expect(result.structuredContent).toEqual({
    version: 1,
    goblin: "freedom",
    kind: "moments",
    moments: [
      { title: "Let go", at: "2026-12-01T09:00:00.000Z" },
      { title: "Let go halfway", at: "2026-11-20T09:00:00.000Z" },
      { title: "Worked through", at: "2026-11-02T09:00:00.000Z" },
    ],
    total: 3,
  });
});

it("is calm about an empty log", async () => {
  expect((await call()).structuredContent).toEqual({
    version: 1,
    goblin: "freedom",
    kind: "moments",
    moments: [],
    total: 0,
  });
});

it("keeps an integrated moment's own date through edits and archiving", async () => {
  const id = at("2026-11-02T09:00:00Z", () => integrate(note("First words")));
  at("2026-11-05T09:00:00Z", () =>
    service.updateDisturbance(id, { title: "Better words" }),
  );
  at("2026-11-09T09:00:00Z", () => service.transition(id, "archived"));
  expect(await moments()).toEqual([
    ["Better words", "2026-11-02T09:00:00.000Z"],
  ]);
});

it("uses the latest reflection when a moment was opened again", async () => {
  const id = at("2026-11-02T09:00:00Z", () => integrate(note("Came back")));
  at("2026-11-10T09:00:00Z", () => service.transition(id, "ready"));
  expect(await moments()).toEqual([]);
  at("2026-11-12T09:00:00Z", () => integrate(id));
  expect(await moments()).toEqual([["Came back", "2026-11-12T09:00:00.000Z"]]);
});

it("gives no date for a closed moment whose closing time was written over", async () => {
  const [edited, archived, earlier] = ["Edited", "Archived", "Edited before"];
  const ids = at("2026-11-02T09:00:00Z", () =>
    [edited, archived, earlier].map(note),
  );
  at("2026-11-03T09:00:00Z", () =>
    service.updateDisturbance(ids[2]!, { raw_note: "said better" }),
  );
  at("2026-11-04T09:00:00Z", () => ids.forEach((id) => service.close(id)));
  at("2026-11-05T09:00:00Z", () => {
    service.updateDisturbance(ids[0]!, { raw_note: "said better" });
    service.transition(ids[1]!, "archived");
  });
  const listed = await moments();
  expect(listed[0]).toEqual([earlier, "2026-11-04T09:00:00.000Z"]);
  expect(listed.slice(1).sort()).toEqual([
    [archived, null],
    [edited, null],
  ]);
});

it("falls back to the finished reflection when a closing time was written over", async () => {
  const id = at("2026-11-02T09:00:00Z", () => integrate(note("Both")));
  at("2026-11-10T09:00:00Z", () => service.transition(id, "ready"));
  at("2026-11-11T09:00:00Z", () => service.close(id));
  expect(await moments()).toEqual([["Both", "2026-11-11T09:00:00.000Z"]]);
  at("2026-11-12T09:00:00Z", () => service.transition(id, "archived"));
  expect(await moments()).toEqual([["Both", "2026-11-02T09:00:00.000Z"]]);
});

it("covers exactly the 365 days up to now", async () => {
  at("2025-12-08T19:59:59.999Z", () => {
    integrate(note("Just before that"));
    service.close(note("Closed just before that"));
  });
  at("2025-12-08T20:00:00Z", () => integrate(note("A year ago")));
  at("2026-12-08T20:00:00Z", () => service.close(note("Just now")));
  expect(await moments()).toEqual([
    ["Just now", "2026-12-08T20:00:00.000Z"],
    ["A year ago", "2025-12-08T20:00:00.000Z"],
  ]);
});

it("lists the newest 200 and still counts the rest", async () => {
  const first = Date.parse("2026-12-01T00:00:00Z");
  for (let i = 0; i <= 200; i += 1)
    at(new Date(first + i * 60_000).toISOString(), () =>
      service.close(note(`Moment ${i}`)),
    );
  const history = (await call()).structuredContent as History;
  expect(history.total).toBe(201);
  expect(history.moments).toHaveLength(200);
  expect(history.moments[0]!.title).toBe("Moment 200");
  expect(history.moments[199]!.title).toBe("Moment 1");
});

it("shortens titles the way the dashboard does", async () => {
  const words = "word ".repeat(16);
  for (const title of [null, "Two\nlines", `${words}and more`])
    service.close(note(title));
  const dashboard = await client.callTool({
    name: "freedom_show_dashboard",
    arguments: {},
  });
  const { list } = dashboard.structuredContent as {
    list: { done: Array<{ title: string }> };
  };
  const titles = (await moments()).map(([title]) => title);
  expect(titles.sort()).toEqual(
    ["Two lines", "Untitled moment", `${words.trim()}…`].sort(),
  );
  expect(titles).toEqual(list.done.map(({ title }) => title).sort());
});

it("agrees with the list tool on what is completed", async () => {
  integrate(note("Worked through"));
  service.close(note("Let go"));
  service.transition(integrate(note("Worked through, put away")), "archived");
  service.transition(note("Only put away"), "archived");
  service.transition(note("Ready"), "ready");
  service.startSession(note("Under way"));
  const listed = service
    .listDisturbances({ statuses: ["integrated", "closed", "archived"] })
    .items.filter((item) => item.archived_from !== "inbox")
    .map((item) => item.title);
  expect((await moments()).map(([title]) => title).sort()).toEqual(
    listed.sort(),
  );
});

/** Complete a moment with every private field around it filled in. */
function fillEverything(framework: "aware" | "ifs") {
  const secret = (field: string) => `PRIVATE ${field}`;
  const { id } = service.createDisturbance(
    {
      title: `A titled moment, ${framework === "ifs" ? "two" : "one"}`,
      raw_note: secret("raw note"),
      intensity: 4,
      context_tags: [secret("tag")],
    },
    `secret-${framework}`,
  ).record;
  const fields =
    "what_happened sensations emotions judgments resistance desired_outcome people_context";
  service.updateDisturbance(
    id,
    Object.fromEntries(fields.split(" ").map((f) => [f, secret(f)])),
  );
  service.addLinkAttachment(id, secret("file"), "https://private.example/");
  const pattern = service.createLibrary("pattern", {
    name: secret("pattern"),
    description: secret("pattern description"),
    common_triggers: secret("triggers"),
    protective_purpose: secret("purpose"),
    notes: secret("pattern notes"),
  });
  service.linkPattern(id, pattern.id, secret("pattern link"));
  const part = service.parts.create(
    {
      name: secret("part"),
      role: "protector",
      description: secret("part description"),
      body_location: secret("part place"),
      looks_like: secret("part looks"),
      job: secret("part job"),
      fears: secret("part fears"),
      wants_known: secret("part wants"),
      notes: secret("part notes"),
    },
    `part-${framework}`,
  );
  service.parts.link(id, part.id, secret("part link"));
  const session = service.startSession(id, undefined, {
    framework,
    partsWorkReviewed: true,
  });
  service.updateSession(session.id, {
    answers: session.steps.map(() => secret("answer")),
    desired_action: secret("action"),
    ...(framework === "ifs" ? { part_id: part.id } : {}),
  });
  const quality = service.createLibrary("quality", {
    name: secret("quality"),
    description: secret("quality description"),
    embodiment_cues: secret("cues"),
    practices: secret("practices"),
  });
  service.linkQuality(quality.id, { session_id: session.id });
  service.finishSession(session.id, "completed", true);
  return [id, session.id, pattern.id, part.id, quality.id];
}

it("lets out nothing private but titles and dates, and writes nothing", async () => {
  service.preferences.update({ approach: "ifs", notes: "PRIVATE preference" });
  const ids = [...fillEverything("aware"), ...fillEverything("ifs")];
  const contents = () => db.serialize().toString("latin1");
  const changes = () => db.prepare("SELECT total_changes()").pluck().get();
  const [stored, changed] = [contents(), changes()];

  const result = await call();

  expect(changes()).toBe(changed);
  expect(contents()).toBe(stored);
  const day = "2026-12-08T20:00:00.000Z";
  const history = result.structuredContent as History;
  expect(history.total).toBe(2);
  expect(history.moments).toEqual(
    expect.arrayContaining([
      { title: "A titled moment, one", at: day },
      { title: "A titled moment, two", at: day },
    ]),
  );
  const everything = JSON.stringify(result);
  expect(everything).not.toMatch(/private|part|ifs|aware|protector/i);
  for (const id of ids) expect(everything).not.toContain(id);
});

it("shows each journal only its own moments", async () => {
  service.close(note("Mine"));
  const elsewhere = await mkdtemp(join(tmpdir(), "freedom-history-"));
  const other = openDatabase(join(elsewhere, "app.sqlite"));
  const reader = await connect(new FreedomService(other, elsewhere, () => now));
  expect((await call(reader)).structuredContent).toMatchObject({
    moments: [],
    total: 0,
  });
  expect(await moments()).toHaveLength(1);
  await reader.close();
  other.close();
  await rm(elsewhere, { recursive: true, force: true });
});

it("reports a failure without details", async () => {
  service.completedMoments = () => {
    throw new Error("PRIVATE detail");
  };
  const result = await call();
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({ ok: false });
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
});

it("is a read tool that only the page is offered", async () => {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "freedom_show_history")!;
  expect(tool.title).toBe("Show the history");
  expect(tool.annotations?.readOnlyHint).toBe(true);
  expect(tool.inputSchema.properties ?? {}).toEqual({});
  expect(tool._meta).toEqual({ ui: { visibility: ["app"] } });
  expect(tool.description).toContain("Never offer it");
  expect(client.getInstructions()).not.toContain("freedom_show_history");
  const dockerfile = await readFile("Dockerfile", "utf8");
  expect(/WORKSHOP_READ_TOOLS="([^"]+)"/.exec(dockerfile)![1]).toMatch(
    /\bfreedom_show_history\b/,
  );
});
