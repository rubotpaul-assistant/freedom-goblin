// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/main.js";

const disturbance = {
  id: "00000000-0000-4000-8000-000000000001",
  title: null,
  raw_note: "A UI moment",
  occurred_at: "2026-12-08T20:00:00.000Z",
  status: "inbox",
  intensity: 2,
  context_tags: ["work"],
  snoozed_until: null,
};
const pattern = {
  id: "00000000-0000-4000-8000-000000000002",
  name: "Armor",
  description: "Protection",
  status: "active",
};
const quality = {
  id: "00000000-0000-4000-8000-000000000003",
  name: "Courage",
  description: null,
  status: "active",
};
const session = {
  id: "00000000-0000-4000-8000-000000000004",
  disturbance_id: disturbance.id,
  status: "draft",
  framework: "aware",
  current_step: 1,
  answers: [null, null, null, null, null],
  started_at: "2026-12-08T20:00:00.000Z",
};

beforeEach(() => {
  vi.stubGlobal("crypto", {
    randomUUID: () => "00000000-0000-4000-8000-000000000099",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, options?: RequestInit) => {
      const path = input.replace("/api", "");
      let data: unknown = {};
      if (path.startsWith("/unfinished"))
        data = { items: [disturbance], next_cursor: null };
      else if (path.startsWith("/patterns") && !options?.method)
        data = { items: [pattern], next_cursor: null };
      else if (path.startsWith("/qualities") && !options?.method)
        data = { items: [quality], next_cursor: null };
      else if (path.startsWith("/sessions?") || path === "/sessions")
        data = {
          items: [
            {
              ...session,
              status: "completed",
              answers: ["Plain facts", null, null, null, null],
            },
            {
              ...session,
              id: "00000000-0000-4000-8000-000000000007",
              status: "completed",
              framework: "legacy_six",
              answers: ["Older facts", null, null, null, null, null],
            },
          ],
          next_cursor: null,
        };
      else if (path.endsWith("/start")) data = session;
      else if (path.startsWith("/sessions/"))
        data = {
          ...session,
          answers: ["Plain facts", null, null, null, null],
          current_step: 2,
        };
      else if (path === "/export") data = { path: "/tmp/freedom-export.json" };
      return { json: async () => ({ ok: true, data }) } as Response;
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("surfaces library creation failures and retains the entered name", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, options?: RequestInit) => {
      const path = input.replace("/api", "");
      if (path === "/patterns" && options?.method === "POST") {
        return {
          json: async () => ({
            ok: false,
            error: { message: "Name must not be blank" },
          }),
        } as Response;
      }
      const data = path.startsWith("/unfinished")
        ? { items: [disturbance], next_cursor: null }
        : path.startsWith("/patterns")
          ? { items: [pattern], next_cursor: null }
          : { items: [quality], next_cursor: null };
      return { json: async () => ({ ok: true, data }) } as Response;
    }),
  );

  render(<App />);
  await screen.findByText("A UI moment");
  fireEvent.click(screen.getByRole("button", { name: "patterns" }));
  const input = screen.getByLabelText("Name") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  expect((await screen.findByRole("alert")).textContent).toContain(
    "Name must not be blank",
  );
  expect(input.value).toBe("   ");
});

it("drives the browser application across capture, inbox, reflection, libraries, history, settings, and help", async () => {
  render(<App />);
  expect(await screen.findByText("A UI moment")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Status"), {
    target: { value: "ready" },
  });
  fireEvent.change(screen.getByLabelText("Intensity"), {
    target: { value: "2" },
  });
  fireEvent.change(screen.getByLabelText("Context tag"), {
    target: { value: "work" },
  });
  fireEvent.change(screen.getByLabelText("From"), {
    target: { value: "2026-12-08T10:00" },
  });
  fireEvent.change(screen.getByLabelText("Until"), {
    target: { value: "2026-12-08T11:00" },
  });
  fireEvent.change(screen.getByLabelText("Linked pattern"), {
    target: { value: pattern.id },
  });
  fireEvent.click(screen.getByLabelText("Include snoozed"));
  fireEvent.submit(
    screen.getByRole("button", { name: "Apply filters" }).closest("form")!,
  );
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  fireEvent.click(screen.getByRole("button", { name: "Snooze one day" }));

  fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Named" },
  });
  fireEvent.change(screen.getByLabelText("Context tags (comma-separated)"), {
    target: { value: "work, home" },
  });
  fireEvent.change(screen.getByLabelText("Intensity (optional, 0–4)"), {
    target: { value: "" },
  });
  fireEvent.change(screen.getByLabelText("What happened"), {
    target: { value: "Details" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save details" }));

  fireEvent.click(screen.getByRole("button", { name: "capture" }));
  fireEvent.change(screen.getByLabelText("What is present?"), {
    target: { value: "New capture" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save to inbox" }));
  await screen.findByText("A UI moment");
  fireEvent.click(
    screen.getByRole("button", { name: "Begin or resume reflection" }),
  );
  expect(
    await screen.findByText("Step 1 of 5. Every answer is optional."),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Acknowledge/), {
    target: { value: "Plain facts" },
  });
  fireEvent.blur(screen.getByLabelText(/Acknowledge/));
  fireEvent.click(screen.getByRole("button", { name: "Complete reflection" }));
  expect(
    await screen.findByRole("heading", { name: "Session history" }),
  ).toBeTruthy();
  expect(await screen.findByText(/Name it, and the emotion/)).toBeTruthy();
  expect(screen.getByText(/stated as plainly as possible/)).toBeTruthy();
  expect(screen.getByText("Older facts")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "patterns" }));
  expect(await screen.findByText("Protection")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "New pattern" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Updated" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save library item" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Save library item" }),
    ).toBeNull(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Archive" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));

  fireEvent.click(screen.getByRole("button", { name: "qualities" }));
  expect(await screen.findByText("No description yet.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "New quality" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("button", { name: "history" }));
  expect(await screen.findByText("Plain facts")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Export JSON" }));
  expect(await screen.findByText(/freedom-export\.json/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/type DELETE_ALL_USER_DATA/), {
    target: { value: "DELETE_ALL_USER_DATA" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Delete all data" }));
  expect(
    await screen.findByText("All application-managed user data was deleted."),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "help" }));
  expect(
    screen.getByText(/Acceptance never requires tolerating danger/),
  ).toBeTruthy();
});

it("shows the notice and caution when it resumes an IFS reflection", async () => {
  const fetch = vi.mocked(globalThis.fetch);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (input, init) =>
    String(input).endsWith("/start")
      ? ({
          json: async () => ({
            ok: true,
            data: {
              ...session,
              framework: "ifs",
              answers: Array(8).fill(null),
              notice: "Not therapy",
              caution: "Leave this one be",
            },
          }),
        } as Response)
      : original(input, init),
  );
  render(<App />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Begin or resume reflection" }),
  );

  expect((await screen.findByRole("alert")).textContent).toBe(
    "Leave this one be",
  );
  expect(screen.getByText("Not therapy")).toBeTruthy();
  expect(screen.getByText(/Step 1 of 8/)).toBeTruthy();
});

it("allows completion after a newer queued answer save recovers from an earlier failure", async () => {
  let saveAttempts = 0;
  let completed = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, options?: RequestInit) => {
      const path = input.replace("/api", "");
      let data: unknown = {};
      if (path.startsWith("/unfinished"))
        data = { items: [disturbance], next_cursor: null };
      else if (path.startsWith("/patterns"))
        data = { items: [pattern], next_cursor: null };
      else if (path.startsWith("/qualities"))
        data = { items: [quality], next_cursor: null };
      else if (path.startsWith("/sessions?") || path === "/sessions")
        data = { items: [], next_cursor: null };
      else if (path.endsWith("/start")) data = session;
      else if (path.endsWith("/complete")) {
        completed = true;
        data = { ...session, status: "completed" };
      } else if (path.startsWith("/sessions/") && options?.method === "PATCH") {
        saveAttempts += 1;
        if (saveAttempts === 1) throw new Error("temporary save failure");
        data = { ...session, current_step: 3 };
      }
      return { json: async () => ({ ok: true, data }) } as Response;
    }),
  );

  render(<App />);
  await screen.findByText("A UI moment");
  fireEvent.click(
    screen.getByRole("button", { name: "Begin or resume reflection" }),
  );
  const first = await screen.findByLabelText(/Acknowledge/);
  const second = screen.getByLabelText(/Welcome/);
  fireEvent.change(first, { target: { value: "first" } });
  fireEvent.blur(first);
  fireEvent.change(second, { target: { value: "second" } });
  fireEvent.blur(second);
  fireEvent.click(screen.getByRole("button", { name: "Complete reflection" }));

  await waitFor(() => expect(completed).toBe(true));
  expect(saveAttempts).toBe(2);
});

it("scopes save failures to one reflection and displays editor validation errors", async () => {
  const secondDisturbance = {
    ...disturbance,
    id: "00000000-0000-4000-8000-000000000005",
    raw_note: "Another UI moment",
  };
  let completed = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, options?: RequestInit) => {
      const path = input.replace("/api", "");
      if (path.startsWith("/unfinished"))
        return {
          json: async () => ({
            ok: true,
            data: {
              items: [disturbance, secondDisturbance],
              next_cursor: null,
            },
          }),
        } as Response;
      if (path.startsWith("/patterns") || path.startsWith("/qualities"))
        return {
          json: async () => ({
            ok: true,
            data: { items: [], next_cursor: null },
          }),
        } as Response;
      if (path === `/disturbances/${disturbance.id}`)
        return {
          json: async () => ({
            ok: false,
            error: { message: "Title is too long" },
          }),
        } as Response;
      if (path.endsWith("/start")) {
        const disturbanceId = path.split("/")[2]!;
        return {
          json: async () => ({
            ok: true,
            data: {
              ...session,
              id:
                disturbanceId === disturbance.id
                  ? session.id
                  : "00000000-0000-4000-8000-000000000006",
              disturbance_id: disturbanceId,
            },
          }),
        } as Response;
      }
      if (path === `/sessions/${session.id}` && options?.method === "PATCH")
        return {
          json: async () => ({
            ok: false,
            error: { message: "Answer is too long" },
          }),
        } as Response;
      if (path.endsWith("/complete")) {
        completed = true;
        return {
          json: async () => ({
            ok: true,
            data: { ...session, status: "completed" },
          }),
        } as Response;
      }
      if (path.startsWith("/sessions"))
        return {
          json: async () => ({
            ok: true,
            data: { items: [], next_cursor: null },
          }),
        } as Response;
      return { json: async () => ({ ok: true, data: {} }) } as Response;
    }),
  );

  render(<App />);
  await screen.findByText("A UI moment");
  fireEvent.click(screen.getAllByRole("button", { name: "Edit details" })[0]!);
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Still editable" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save details" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Title is too long",
  );
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
    "Still editable",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  fireEvent.click(
    screen.getAllByRole("button", { name: "Begin or resume reflection" })[0]!,
  );
  const answer = await screen.findByLabelText(/Acknowledge/);
  fireEvent.change(answer, { target: { value: "too much" } });
  fireEvent.blur(answer);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Answer is too long",
  );
  fireEvent.click(screen.getByRole("button", { name: "Pause and exit" }));
  expect(screen.getByLabelText(/Acknowledge/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Leave without saving edits" }),
  );
  fireEvent.click(
    screen.getAllByRole("button", { name: "Begin or resume reflection" })[1]!,
  );
  await screen.findByText("Step 1 of 5. Every answer is optional.");
  fireEvent.click(screen.getByRole("button", { name: "Complete reflection" }));
  await waitFor(() => expect(completed).toBe(true));
});

it("covers pagination, snoozed restoration, abandonment, empty values, and visible API errors", async () => {
  let unfinishedPage = 0;
  const snoozed = {
    ...disturbance,
    snoozed_until: "2099-01-01T00:00:00.000Z",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, options?: RequestInit) => {
      const path = input.replace("/api", "");
      if (path === "/disturbances" && options?.method === "POST")
        return {
          json: async () => ({
            ok: false,
            error: { message: "Capture rejected" },
          }),
        } as Response;
      if (path.startsWith("/unfinished")) {
        unfinishedPage += 1;
        return {
          json: async () => ({
            ok: true,
            data: {
              items: [
                unfinishedPage === 1
                  ? snoozed
                  : { ...snoozed, id: "00000000-0000-4000-8000-000000000005" },
              ],
              next_cursor: unfinishedPage === 1 ? "next" : null,
            },
          }),
        } as Response;
      }
      if (path.startsWith("/patterns"))
        return {
          json: async () => ({
            ok: true,
            data: {
              items: [{ ...pattern, status: "archived" }],
              next_cursor: null,
            },
          }),
        } as Response;
      if (path.startsWith("/qualities"))
        return {
          json: async () => ({
            ok: true,
            data: { items: [], next_cursor: null },
          }),
        } as Response;
      if (path.endsWith("/start"))
        return { json: async () => ({ ok: true, data: session }) } as Response;
      if (path.includes("/abandon") || path.includes("/snooze"))
        return { json: async () => ({ ok: true, data: session }) } as Response;
      return { json: async () => ({ ok: true, data: {} }) } as Response;
    }),
  );

  render(<App />);
  expect(await screen.findAllByText("A UI moment")).toHaveLength(2);
  fireEvent.click(screen.getAllByRole("button", { name: "Unsnooze" })[0]!);
  fireEvent.click(screen.getAllByRole("button", { name: "Edit details" })[0]!);
  fireEvent.change(screen.getByLabelText("Raw note"), {
    target: { value: "" },
  });
  fireEvent.change(screen.getByLabelText("Intensity (optional, 0–4)"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "reflection" }));
  expect(
    screen.getByText("Select a disturbance from the inbox to begin."),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "inbox" }));
  fireEvent.click(
    screen.getAllByRole("button", { name: "Begin or resume reflection" })[0]!,
  );
  expect(
    await screen.findByText("Step 1 of 5. Every answer is optional."),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Abandon" }));
  expect(
    await screen.findByRole("heading", { name: "Unfinished inbox" }),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "patterns" }));
  expect(await screen.findByRole("button", { name: "Restore" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  fireEvent.click(screen.getByRole("button", { name: "capture" }));
  fireEvent.change(screen.getByLabelText("What is present?"), {
    target: { value: "Rejected" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save to inbox" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Capture rejected",
  );
});

it("prevents overlapping reflection starts from replacing the active draft", async () => {
  let resolveStart: ((response: Response) => void) | undefined;
  let startRequests = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const path = input.replace("/api", "");
      if (path.startsWith("/unfinished"))
        return {
          json: async () => ({
            ok: true,
            data: {
              items: [
                disturbance,
                { ...disturbance, id: "00000000-0000-4000-8000-000000000005" },
              ],
              next_cursor: null,
            },
          }),
        } as Response;
      if (path.startsWith("/patterns") || path.startsWith("/qualities"))
        return {
          json: async () => ({
            ok: true,
            data: { items: [], next_cursor: null },
          }),
        } as Response;
      if (path.endsWith("/start")) {
        startRequests += 1;
        return new Promise<Response>((resolve) => {
          resolveStart = resolve;
        });
      }
      return { json: async () => ({ ok: true, data: {} }) } as Response;
    }),
  );

  render(<App />);
  const startButtons = await screen.findAllByRole("button", {
    name: "Begin or resume reflection",
  });
  fireEvent.click(startButtons[0]!);
  fireEvent.click(startButtons[1]!);

  await waitFor(() => expect(startRequests).toBe(1));
  expect(startButtons.every((button) => button.hasAttribute("disabled"))).toBe(
    true,
  );
  resolveStart?.({
    json: async () => ({ ok: true, data: session }),
  } as Response);
  expect(
    await screen.findByText("Step 1 of 5. Every answer is optional."),
  ).toBeTruthy();
});

it("retries an unchanged capture with the original receipt after a lost response", async () => {
  const fetch = vi.mocked(globalThis.fetch);
  const original = fetch.getMockImplementation()!;
  const keys: string[] = [];
  let ids = 0;
  vi.stubGlobal("crypto", { randomUUID: () => String(++ids) });
  fetch.mockImplementation(async (input, init) => {
    if (input === "/api/disturbances" && init?.method === "POST") {
      keys.push(JSON.parse(String(init.body)).idempotency_key);
      if (keys.length === 1) throw Error("Response lost");
    }
    return original(input, init);
  });
  render(<App />);
  await screen.findByText("A UI moment");
  fireEvent.click(screen.getByRole("button", { name: "capture" }));
  fireEvent.change(screen.getByLabelText("What is present?"), {
    target: { value: "Retry me" },
  });
  const submit = screen.getByRole("button", { name: "Save to inbox" });
  fireEvent.click(submit);
  await screen.findByRole("alert");
  fireEvent.click(submit);
  await screen.findByText("A UI moment");
  expect(keys).toEqual(["1", "1"]);
});
