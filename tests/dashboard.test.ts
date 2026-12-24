import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  dashboard,
  link,
  pageHtml,
  summary,
  type Checklist,
} from "../src/dashboard.js";
import { openDatabase, type Sqlite } from "../src/database.js";
import type { DisturbanceStatus } from "../src/domain.js";
import { createMcpServer } from "../src/mcp.js";
import { FreedomService } from "../src/service.js";

// The page is built in Geoffe-Ga/geoffe-gallinger (workshop-dashboard/). Copy a
// new build here and update this hash together; don't edit the copy.
const pageSha256 =
  "3690f526e55f58163a6cde58960ae4057913e32f6e50fd439b4412417261fd15";
const pageUri = "ui://freedom-goblin/dashboard.html";
const nothing: Checklist = {
  noted: 0,
  under_way: 0,
  checked_off: 0,
  open: [],
  done: [],
};

let dir: string, db: Sqlite, service: FreedomService, client: Client, now: Date;
let made: number;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "freedom-dashboard-"));
  db = openDatabase(join(dir, "app.sqlite"));
  now = new Date("2026-12-08T20:00:00.000Z");
  made = 0;
  service = new FreedomService(db, dir, () => now);
  client = new Client({ name: "dashboard-test", version: "1.0.0" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await createMcpServer(service).connect(far);
  await client.connect(near);
});

afterEach(async () => {
  await client.close();
  db.close();
  await rm(dir, { recursive: true, force: true });
});

/** Note a made-up moment, each one an hour after the one before. */
function note(title: string | null, status: DisturbanceStatus = "inbox") {
  made += 1;
  const { id } = service.createDisturbance(
    {
      title,
      raw_note: "made-up note",
      occurred_at: new Date(Date.UTC(2026, 11, 1, made)).toISOString(),
    },
    `note-${made}`,
  ).record;
  if (status === "integrated") {
    const session = service.startSession(id);
    service.finishSession(session.id, "completed", true);
  } else service.transition(id, status);
  return id;
}

const show = () =>
  client.callTool({ name: "freedom_show_dashboard", arguments: {} });

it("ships the shared page unedited", async () => {
  const page = await pageHtml();
  expect(createHash("sha256").update(page).digest("hex")).toBe(pageSha256);
});

it("lists open moments and checked-off ones, newest first", async () => {
  note("First noted");
  note("Being looked at", "in_repatterning");
  note("Ready to look at", "ready");
  note("Worked through", "integrated");
  note("Let go", "closed");
  note("Put away", "archived");

  const result = await show();

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toEqual({
    version: 1,
    goblin: "freedom",
    empty: false,
    main: { value: "3", label: "waiting" },
    line: "No hurry on any of them",
    bubbles: [
      { glyph: "mail", value: "2", label: "noted" },
      { glyph: "half", value: "1", label: "under way" },
      { glyph: "bird", value: "3", label: "checked off" },
    ],
    list: {
      open: [
        { title: "Ready to look at" },
        { title: "Being looked at" },
        { title: "First noted" },
      ],
      open_total: 3,
      done: [
        { title: "Put away" },
        { title: "Let go" },
        { title: "Worked through" },
      ],
      done_total: 3,
    },
    action: {
      label: "Open one",
      say: "I'd like to open something from my log.",
    },
    link: "https://geoffe-gallinger.com/workshop/freedom-goblin/dashboard/",
  });
  // The text goes to every chat, so it holds counts and no titles.
  expect(result.content).toEqual([
    {
      type: "text",
      text: `3 waiting, 3 checked off. Dashboard: ${link}`,
    },
  ]);
});

it("is calm about an empty log", async () => {
  const result = await show();
  expect(result.structuredContent).toEqual({
    version: 1,
    goblin: "freedom",
    empty: true,
    main: null,
    line: "Nothing waiting",
    bubbles: [],
    action: {
      label: "Note a moment",
      say: "I'd like to note a moment in my log.",
    },
    link,
  });
  expect(result.content).toEqual([
    { type: "text", text: `Nothing waiting. Dashboard: ${link}` },
  ]);
});

it("keeps the archive when nothing is open", () => {
  const checklist = { ...nothing, checked_off: 1, done: ["Let go"] };
  expect(dashboard(checklist)).toMatchObject({
    empty: false,
    main: { value: "0", label: "waiting" },
    line: "Nothing waiting",
    action: { label: "Note a moment" },
    list: {
      open: [],
      open_total: 0,
      done: [{ title: "Let go" }],
      done_total: 1,
    },
  });
  expect(summary(checklist)).toMatch(/^0 waiting, 1 checked off\. /);
});

it("leaves a snoozed moment out until its time comes", async () => {
  service.snooze(note("Later"), "2026-12-09T20:00:00.000Z");
  expect((await show()).structuredContent).toMatchObject({ empty: true });

  note("Now");
  expect((await show()).structuredContent).toMatchObject({
    main: { value: "1" },
    line: "No hurry on this one",
    list: { open: [{ title: "Now" }], open_total: 1 },
  });

  now = new Date("2026-12-09T20:00:00.000Z");
  expect((await show()).structuredContent).toMatchObject({
    main: { value: "2" },
    list: { open: [{ title: "Now" }, { title: "Later" }], open_total: 2 },
  });
});

it("holds at most 20 titles of each kind and counts the rest", async () => {
  for (let i = 1; i <= 21; i += 1) {
    note(`Open ${i}`);
    note(`Done ${i}`, "closed");
  }
  const { list } = (await show()).structuredContent as ReturnType<
    typeof dashboard
  > & { list: { open: unknown[]; done: unknown[] } };
  expect(list).toMatchObject({ open_total: 21, done_total: 21 });
  expect([list.open.length, list.done.length]).toEqual([20, 20]);
  expect([list.open[0], list.open[19]]).toEqual([
    { title: "Open 21" },
    { title: "Open 2" },
  ]);
  expect(list.done[0]).toEqual({ title: "Done 21" });
});

it("cuts long titles at a word and names the untitled ones", () => {
  const words = "word ".repeat(16);
  const titles = [
    null,
    "  \n ",
    "Two\nlines",
    "x".repeat(80),
    "x".repeat(81),
    `${words}and more`,
    "🐦".repeat(81),
    "<b>odd</b>",
  ];
  const data = dashboard({ ...nothing, noted: titles.length, open: titles });
  expect(data).toMatchObject({
    list: {
      open: [
        { title: "Untitled moment" },
        { title: "Untitled moment" },
        { title: "Two lines" },
        { title: "x".repeat(80) },
        { title: `${"x".repeat(79)}…` },
        { title: `${words.trim()}…` },
        { title: `${"🐦".repeat(79)}…` },
        { title: "<b>odd</b>" },
      ],
    },
  });
});

it("writes large counts with separators", () => {
  const checklist = { ...nothing, noted: 1200, under_way: 34 };
  expect(dashboard(checklist).main).toEqual({
    value: "1,234",
    label: "waiting",
  });
  expect(summary(checklist)).toMatch(/^1,234 waiting, 0 checked off\. /);
});

/** Fill every private field there is, all around one moment. */
function fillEverything(title: string | null, status: DisturbanceStatus) {
  const secret = (field: string) => `PRIVATE ${field}`;
  const id = service.createDisturbance(
    {
      title,
      raw_note: secret("raw note"),
      intensity: 4,
      context_tags: [secret("tag")],
    },
    `secret-${status}`,
  ).record.id;
  service.updateDisturbance(
    id,
    Object.fromEntries(
      [
        "what_happened",
        "sensations",
        "emotions",
        "judgments",
        "resistance",
        "desired_outcome",
        "people_context",
      ].map((field) => [field, secret(field)]),
    ),
  );
  service.addLinkAttachment(id, secret("file"), "https://private.example/");
  const pattern = service.createLibrary("pattern", {
    name: secret("pattern"),
    notes: secret("pattern notes"),
  });
  service.linkPattern(id, pattern.id, secret("pattern link"));
  const part = service.parts.create(
    { name: secret("part"), fears: secret("part fears") },
    `part-${status}`,
  );
  service.parts.link(id, part.id, secret("part link"));
  const session = service.startSession(id);
  service.updateSession(session.id, {
    answers: [secret("answer"), null, null, null, null],
    desired_action: secret("action"),
  });
  const quality = service.createLibrary("quality", {
    name: secret("quality"),
    practices: secret("practices"),
  });
  service.linkQuality(quality.id, { session_id: session.id });
  if (status === "integrated")
    service.finishSession(session.id, "completed", true);
  else service.transition(id, status);
  return id;
}

it("never shows anything private but titles", async () => {
  const ids = [
    fillEverything("A titled moment", "in_repatterning"),
    fillEverything(null, "ready"),
    fillEverything(null, "integrated"),
    fillEverything("Let go", "closed"),
  ];

  const result = await show();

  expect(result.structuredContent).toMatchObject({
    list: {
      open: expect.arrayContaining([
        { title: "A titled moment" },
        { title: "Untitled moment" },
      ]),
      done: expect.arrayContaining([
        { title: "Untitled moment" },
        { title: "Let go" },
      ]),
    },
  });
  const everything = JSON.stringify(result);
  expect(everything).not.toMatch(/private/i);
  for (const id of ids) expect(everything).not.toContain(id);
  const text = JSON.stringify(result.content);
  expect(text).not.toMatch(/titled moment|let go/i);
});

it("writes nothing", async () => {
  fillEverything("A titled moment", "ready");
  const changes = () => db.prepare("SELECT total_changes()").pluck().get();
  const before = changes();
  await show();
  expect(changes()).toBe(before);
});

it("reports a failure without details", async () => {
  service.checklist = () => {
    throw new Error("PRIVATE detail");
  };
  const result = await show();
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toEqual({
    ok: false,
    error: {
      code: "VALIDATION_ERROR",
      message: "The operation could not be completed",
      field: null,
    },
  });
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
});

it("leads a chat from the tool to the page that draws it", async () => {
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "freedom_show_dashboard")!;
  expect(tool.title).toBe("Show the dashboard");
  expect(tool.annotations?.readOnlyHint).toBe(true);
  expect(tool.inputSchema.required ?? []).toEqual([]);
  expect(tool._meta).toMatchObject({ ui: { resourceUri: pageUri } });
  expect(tool.description).toContain("Never offer it yourself");
  expect(client.getInstructions()).toContain("freedom_show_dashboard draws");

  const { resources } = await client.listResources();
  expect(resources.map(({ uri }) => uri)).toEqual([pageUri]);
  const { contents } = await client.readResource({ uri: pageUri });
  expect(contents).toEqual([
    {
      uri: pageUri,
      mimeType: "text/html;profile=mcp-app",
      text: await pageHtml(),
      _meta: { ui: { prefersBorder: false } },
    },
  ]);
});
