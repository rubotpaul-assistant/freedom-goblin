import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: ["tests/e2e/**", "node_modules/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      thresholds: { branches: 90, functions: 90, lines: 90, statements: 90 },
      exclude: ["src/main.tsx", "src/mcp.ts", "src/server.ts"],
    },
  },
});
