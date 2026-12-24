// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import { App } from "../src/main.js";
import { whenToSeeATherapist } from "../src/reflection.js";
import { buildApp } from "../src/server.js";
import { FreedomService } from "../src/service.js";

// The app talks to the real API over an in-memory journal, so these tests fail
// if the two stop agreeing.
let db: Sqlite;
let service: FreedomService;
let refuse: (path: string, method: string) => boolean;

beforeEach(() => {
  db = openDatabase(":memory:");
  service = new FreedomService(db, mkdtempSync(join(tmpdir(), "freedom-ui-")));
  const server = buildApp(service);
  refuse = () => false;
  vi.stubGlobal("fetch", async (url: string, options: RequestInit = {}) => {
    const method = (options.method ?? "GET") as "GET";
    if (refuse(url, method))
      return {
        json: async () => ({ ok: false, error: { message: "Try again" } }),
      };
    const response = await server.inject({
      method,
      url,
      headers: { ...(options.headers as Record<string, string>) },
      ...(options.body ? { payload: String(options.body) } : {}),
    });
    return { json: async () => response.json() };
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  db.close();
});

const tab = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string) => screen.findByRole("button", { name });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("shows the therapist list first, then meets and adds a part", async () => {
  const item = service.createDisturbance({ title: "Missed the bus" }, "a");
  render(<App />);

  fireEvent.click(await button("Meet the part behind this"));
  expect(await screen.findByText(whenToSeeATherapist[0])).toBeTruthy();
  expect(service.listSessions().items).toEqual([]);

  fireEvent.click(await button("Not today"));
  expect(screen.queryByText(whenToSeeATherapist[0])).toBeNull();

  fireEvent.click(await button("Meet the part behind this"));
  fireEvent.click(await button("None of these is true, begin"));
  expect(await screen.findByText(/It isn't therapy/)).toBeTruthy();
  expect(screen.getByText(/Step 1 of 8/)).toBeTruthy();

  type("Or someone new", "The Timekeeper");
  fireEvent.click(await button("Add this part"));
  await waitFor(() =>
    expect(service.parts.list().items[0]?.name).toBe("The Timekeeper"),
  );
  const [part] = service.parts.list().items;
  await waitFor(() =>
    expect(service.parts.get(part!.id).trailheads[0]?.disturbance_id).toBe(
      item.record.id,
    ),
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("A part you know") as HTMLSelectElement).value,
    ).toBe(part!.id),
  );

  type("A part you know", "");
  await waitFor(() =>
    expect(service.listSessions().items[0]?.part_id).toBeNull(),
  );
});

it("keeps answers and the chosen part together", async () => {
  service.createDisturbance({ title: "Missed the bus" }, "a");
  const part = service.parts.create({ job: "keeps watch" });
  render(<App />);
  fireEvent.click(await button("Meet the part behind this"));
  fireEvent.click(await button("None of these is true, begin"));
  await screen.findByRole("option", { name: "Unnamed part" });

  type("A part you know", part.id);
  type(/^1. Arrive/, "Settled");
  fireEvent.blur(screen.getByLabelText(/^1. Arrive/));

  await waitFor(() =>
    expect(service.listSessions().items[0]).toMatchObject({
      part_id: part.id,
      answers: ["Settled", null, null, null, null, null, null, null],
      current_step: 2,
    }),
  );
});

it("warns as soon as the chosen part is an exile, and only then", async () => {
  service.createDisturbance({ title: "Missed the bus" }, "a");
  const exile = service.parts.create({ name: "Small one", role: "exile" });
  render(<App />);
  fireEvent.click(await button("Meet the part behind this"));
  fireEvent.click(await button("None of these is true, begin"));
  await screen.findByRole("option", { name: "Small one" });

  type("A part you know", exile.id);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "leave it be here",
  );
  type("A part you know", "");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("holds on to a chosen part until it is saved", async () => {
  service.createDisturbance({ title: "Missed the bus" }, "a");
  const part = service.parts.create({ name: "The Timekeeper" });
  render(<App />);
  fireEvent.click(await button("Meet the part behind this"));
  fireEvent.click(await button("None of these is true, begin"));
  await screen.findByRole("option", { name: "The Timekeeper" });

  refuse = (path, method) => method === "PATCH" || path.endsWith("/parts");
  type("A part you know", part.id);
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Reflection edits have not been saved. Try again",
  );
  fireEvent.click(await button("Complete reflection"));
  await waitFor(() =>
    expect(service.listSessions().items[0]?.completed_at).toBeNull(),
  );
  refuse = () => false;
  type(/^1. Arrive/, "Settled");
  fireEvent.blur(screen.getByLabelText(/^1. Arrive/));
  await waitFor(() =>
    expect(service.listSessions().items[0]).toMatchObject({
      part_id: part.id,
      answers: ["Settled", null, null, null, null, null, null, null],
    }),
  );
  fireEvent.click(await button("Complete reflection"));
  await waitFor(() =>
    expect(service.listSessions().items[0]?.completed_at).toBeTruthy(),
  );
});

it("finishes adding a part before it completes the reflection", async () => {
  service.createDisturbance({ title: "Missed the bus" }, "a");
  render(<App />);
  fireEvent.click(await button("Meet the part behind this"));
  fireEvent.click(await button("None of these is true, begin"));

  await screen.findByLabelText("Or someone new");
  refuse = (path, method) => method === "POST" && path.endsWith("/parts");
  type("Or someone new", "The Timekeeper");
  fireEvent.click(await button("Add this part"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Reflection edits have not been saved. Try again",
  );
  refuse = () => false;
  fireEvent.click(await button("Retry save"));
  fireEvent.click(await button("Complete reflection"));

  await waitFor(() =>
    expect(service.listSessions().items[0]?.completed_at).toBeTruthy(),
  );
  const { items } = service.parts.list();
  expect(items.map((part) => part.name)).toEqual(["The Timekeeper"]);
  expect(service.listSessions().items[0]?.part_id).toBe(items[0]!.id);
});

it("explains why an open AWARE reflection can't become an IFS one", async () => {
  const { record } = service.createDisturbance({ title: "Bus" }, "a");
  service.startSession(record.id);
  render(<App />);

  fireEvent.click(await button("Meet the part behind this"));

  expect((await screen.findByRole("alert")).textContent).toContain(
    "already has an open AWARE reflection",
  );
});

it("adds, edits, archives, restores and deletes a part", async () => {
  render(<App />);
  tab("parts");
  fireEvent.click(await button("Add a part"));
  fireEvent.click(await button("Cancel"));
  fireEvent.click(await button("Add a part"));
  fireEvent.click(await button("Save part"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "a name can wait",
  );

  type("What it does for you", "Keeps me on time");
  fireEvent.click(await button("Save part"));
  const unnamed = await screen.findByRole("heading", { name: "Unnamed part" });
  expect(screen.queryByRole("alert")).toBeNull();
  const card = within(unnamed.closest("article")!);
  expect(card.getByText("Keeps me on time")).toBeTruthy();
  expect(card.queryByText("Where you feel it")).toBeNull();

  fireEvent.click(card.getByRole("button", { name: "Edit" }));
  type(/likes to be called/, "The Timekeeper");
  fireEvent.click(await button("Save part"));
  expect(
    await screen.findByRole("heading", { name: "The Timekeeper" }),
  ).toBeTruthy();

  fireEvent.click(await button("Archive"));
  fireEvent.click(await button("Restore"));
  await button("Archive");
  fireEvent.click(await button("Delete"));
  await waitFor(() => expect(service.parts.list(true).items).toEqual([]));
});

it("saves the preferred approach and uses it for new reflections", async () => {
  service.createDisturbance({ title: "Missed the bus" }, "a");
  render(<App />);
  tab("settings");
  const label = "Begin new reflections with";
  await waitFor(() =>
    expect((screen.getByLabelText(label) as HTMLSelectElement).disabled).toBe(
      false,
    ),
  );

  type(label, "ifs");
  await waitFor(() => expect(service.preferences.get().approach).toBe("ifs"));
  refuse = (path) => path.endsWith("/preferences");
  type(label, "aware");
  expect((await screen.findByRole("alert")).textContent).toBe("Try again");

  tab("inbox");
  fireEvent.click(await button("Begin or resume reflection"));
  expect(await screen.findByText(whenToSeeATherapist[0])).toBeTruthy();
});

it("reports parts and preferences that can't be loaded", async () => {
  render(<App />);
  await button("parts");
  refuse = (path) => path.endsWith("/parts") || path.endsWith("/preferences");
  tab("parts");
  expect((await screen.findByRole("alert")).textContent).toBe("Try again");
  tab("settings");
  expect(await screen.findByText("How you like to reflect")).toBeTruthy();
});

it("explains parts work and its limits in help", async () => {
  render(<App />);
  tab("help");
  expect(await screen.findByText(/a trained therapist/)).toBeTruthy();
  expect(screen.getByText(/more flooded than curious/)).toBeTruthy();
});
