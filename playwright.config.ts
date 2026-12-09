import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: "http://127.0.0.1:5173" },
  webServer: [
    {
      command: "npm run server",
      url: "http://127.0.0.1:4317/api/unfinished",
      reuseExistingServer: false,
      env: { FREEDOM_DATA_DIR: "test-results/e2e-data" },
    },
    {
      command: "npm run dev",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
    },
  ],
});
