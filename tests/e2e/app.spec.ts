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

test("shows user-authority safety copy", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "help" }).click();
  await expect(
    page.getByText(/Acceptance never requires tolerating danger/),
  ).toBeVisible();
  await expect(page.getByText(/not therapy, diagnosis/)).toBeVisible();
});
