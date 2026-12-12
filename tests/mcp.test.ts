import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it } from "vitest";

let dir: string;
let client: Client;
let transport: StdioClientTransport;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "freedom-mcp-"));
  transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/mcp.ts"],
    env: { ...process.env, FREEDOM_DATA_DIR: dir } as Record<string, string>,
  });
  client = new Client({ name: "freedom-test", version: "1.0.0" });
  await client.connect(transport);
});

afterEach(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

it("discovers the complete tool surface and calls through stdio", async () => {
  const tools = await client.listTools();
  expect(tools.tools.length).toBeGreaterThanOrEqual(29);
  expect(tools.tools.map((tool) => tool.name)).toContain("freedom_export_data");
  const patternSchema = tools.tools.find(
    (tool) => tool.name === "freedom_create_pattern",
  )!.inputSchema as { properties: Record<string, unknown> };
  const qualitySchema = tools.tools.find(
    (tool) => tool.name === "freedom_create_quality",
  )!.inputSchema as { properties: Record<string, unknown> };
  expect(patternSchema.properties).toHaveProperty("notes");
  expect(patternSchema.properties).not.toHaveProperty("practices");
  expect(qualitySchema.properties).toHaveProperty("practices");
  expect(qualitySchema.properties).not.toHaveProperty("notes");
  const created = await client.callTool({
    name: "freedom_create_disturbance",
    arguments: { idempotency_key: "mcp-1", raw_note: "private MCP test" },
  });
  expect(created.structuredContent).toMatchObject({
    ok: true,
    data: { record: { status: "inbox" }, replayed: false },
  });
  const unfinished = await client.callTool({
    name: "freedom_list_unfinished",
    arguments: {},
  });
  expect(unfinished.structuredContent).toMatchObject({
    ok: true,
    data: { items: [{ raw_note: "private MCP test" }] },
  });
  const invalid = await client.callTool({
    name: "freedom_delete_all_data",
    arguments: { confirmation: "wrong" },
  });
  expect(invalid.isError).toBe(true);
});

it("serves inline Workshop exports from each tester's persistent store", async () => {
  const hostedClient = async (store: string) => {
    const hosted = new Client({ name: "workshop-test", version: "1" });
    await hosted.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", "src/mcp.ts"],
        env: {
          ...process.env,
          WORKSHOP_DATA_DIR: join(dir, store),
          FREEDOM_DATA_DIR: dir,
        } as Record<string, string>,
      }),
    );
    return hosted;
  };
  const writer = await hostedClient("first");
  try {
    const { tools } = await writer.listTools();
    expect(
      tools.find((t) => t.name === "freedom_add_attachment")?.description,
    ).toContain("cannot download its bytes");
    const result = await writer.callTool({
      name: "freedom_create_disturbance",
      arguments: { title: "Fixture", idempotency_key: "one" },
    });
    expect(result.structuredContent).toMatchObject({ ok: true });
  } finally {
    await writer.close();
  }
  for (const [store, expected] of [
    ["first", [{ title: "Fixture" }]],
    ["second", []],
  ] as const) {
    const reader = await hostedClient(store);
    try {
      const result = await reader.callTool({
        name: "freedom_export_data",
        arguments: { format: "json" },
      });
      expect(result.structuredContent).toMatchObject({
        ok: true,
        data: { disturbances: expected },
      });
      const csv = await reader.callTool({
        name: "freedom_export_data",
        arguments: { format: "csv" },
      });
      expect(csv.structuredContent).toMatchObject({
        ok: true,
        data: {
          "disturbances.csv":
            store === "first" ? expect.stringContaining("Fixture") : "",
        },
      });
    } finally {
      await reader.close();
    }
  }
}, 20000);
