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
  await expect(page.getByText("Step 1 of 6")).toBeVisible();
  await page.getByLabel(/What happened, stated/).fill("The plain facts");
  await page.getByLabel(/What happened, stated/).blur();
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
  await page.getByLabel(/What happened, stated/).fill("The saved plain facts");
  await page.getByLabel(/What happened, stated/).blur();
  await page.getByRole("button", { name: "Complete reflection" }).click();
  await page.getByText("Read reflection").click();
  await expect(page.getByText("The saved plain facts")).toBeVisible();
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
