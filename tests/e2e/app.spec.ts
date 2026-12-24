import { expect, test } from "@playwright/test";

test.beforeEach(async ({ request }) => {
  await request.post("http://127.0.0.1:4317/api/delete-all", {
    data: { confirmation: "DELETE_ALL_USER_DATA" },
  });
});

test("captures and resumes a reflection", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "capture" }).click();
  await page.getByLabel("What is present?").fill("A private test disturbance");
  await page.getByRole("button", { name: "Save to inbox" }).click();
  await expect(page.getByText("A private test disturbance")).toBeVisible();
  await page
    .getByRole("button", { name: "Begin or resume reflection" })
    .click();
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await page.getByLabel(/Acknowledge/).fill("The plain facts");
  await page.getByLabel(/Acknowledge/).blur();
  await page.getByRole("button", { name: "Pause and exit" }).click();
  await expect(
    page.getByRole("heading", { name: "Unfinished inbox" }),
  ).toBeVisible();
});

test("shows completed answers in reflection history", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "capture" }).click();
  await page.getByLabel("What is present?").fill("A completed reflection");
  await page.getByRole("button", { name: "Save to inbox" }).click();
  await page
    .getByRole("button", { name: "Begin or resume reflection" })
    .click();
  await page.getByLabel(/Acknowledge/).fill("The saved plain facts");
  await page.getByLabel(/Acknowledge/).blur();
  await page.getByRole("button", { name: "Complete reflection" }).click();
  await page.getByText("Read reflection").click();
  await expect(page.getByText("The saved plain facts")).toBeVisible();
});

test("meets the part behind a disturbance and finds it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "capture", exact: true }).click();
  await page.getByLabel("What is present?").fill("Missed the bus");
  await page.getByRole("button", { name: "Save to inbox" }).click();
  await page.getByRole("button", { name: "Meet the part behind this" }).click();
  await expect(
    page.getByText(/start with a trained therapist instead/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "None of these is true, begin" })
    .click();
  await expect(page.getByText(/It isn't therapy/)).toBeVisible();
  await expect(page.getByText("Step 1 of 8")).toBeVisible();
  await page.getByLabel("Or someone new").fill("The Timekeeper");
  await page.getByRole("button", { name: "Add this part" }).click();
  await expect(page.getByLabel("A part you know")).toHaveValue(/.+/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.getByRole("button", { name: "Pause and exit" }).click();
  await page.getByRole("button", { name: "parts", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "The Timekeeper" }),
  ).toBeVisible();
});

test("shows user-authority safety copy", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "help" }).click();
  await expect(
    page.getByText(/Acceptance never requires tolerating danger/),
  ).toBeVisible();
  await expect(page.getByText(/not therapy, diagnosis/)).toBeVisible();
});

test("filters and snoozes inbox items", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "capture" }).click();
  await page.getByLabel("What is present?").fill("Filter me");
  await page.getByRole("button", { name: "Save to inbox" }).click();

  await page.getByLabel("Status").selectOption("ready");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("Filter me")).not.toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Filter me")).toBeVisible();

  await page.getByRole("button", { name: "Snooze one day" }).click();
  await expect(page.getByText("Filter me")).not.toBeVisible();
  await page.getByLabel("Include snoozed").check();
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("Filter me")).toBeVisible();
  await page.getByRole("button", { name: "Unsnooze" }).click();
  await expect(
    page.getByRole("button", { name: "Snooze one day" }),
  ).toBeVisible();
});

test("creates, edits, archives, and deletes a library item", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "patterns" }).click();
  await page.getByLabel("Name").fill("Old pattern name");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(
    page.getByRole("heading", { name: "Old pattern name" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Name").nth(1).fill("Renamed pattern");
  await page.getByLabel("Description").fill("Named by the user");
  await page.getByRole("button", { name: "Save library item" }).click();
  await expect(
    page.getByRole("heading", { name: "Renamed pattern" }),
  ).toBeVisible();
  await expect(page.getByText("Named by the user")).toBeVisible();

  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByRole("heading", { name: "Renamed pattern" }),
  ).not.toBeVisible();
});

test("preserves a mobile reflection across a failed save and retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "capture", exact: true }).click();
  await page.getByLabel("What is present?").fill("A".repeat(80));
  await page.getByRole("button", { name: "Save to inbox" }).click();
  const start = page.getByRole("button", {
    name: "Begin or resume reflection",
  });
  await expect(start).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await start.click();
  const answer = page.getByLabel(/Acknowledge/);
  await answer.focus();
  await answer.blur();
  await expect(page.getByText("Step 1 of 5.", { exact: false })).toBeVisible();
  await page.route("**/api/sessions/*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: { message: "Try again" } }),
    }),
  );
  await answer.fill("Fixture reflection");
  await page.getByRole("button", { name: "Pause and exit" }).click();
  await expect(page.getByRole("alert")).toContainText("not been saved");
  await expect(answer).toHaveValue("Fixture reflection");
  await page.unroute("**/api/sessions/*");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Pause and exit" }).click();
  await page.reload();
  await start.click();
  await expect(answer).toHaveValue("Fixture reflection");
});

test("exports CSV and erases unsaved capture text after confirmed deletion", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "capture", exact: true }).click();
  await page.getByLabel("What is present?").fill("Private unsaved sample");
  await page.getByRole("button", { name: "settings", exact: true }).click();
  await page.getByRole("button", { name: "Export CSV" }).click();
  await expect(page.getByRole("status")).toContainText("Export created at");
  const erase = page.getByRole("button", { name: "Delete all data" });
  await expect(erase).toBeDisabled();
  await page
    .getByLabel(/type DELETE_ALL_USER_DATA/)
    .fill("DELETE_ALL_USER_DATA");
  await erase.click();
  await expect(page.getByRole("status")).toContainText("was deleted");
  await page.getByRole("button", { name: "capture", exact: true }).click();
  await expect(page.getByLabel("What is present?")).toHaveValue("");
});
