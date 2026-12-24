import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { InjectOptions } from "light-my-request";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Sqlite } from "../src/database.js";
import { createMcpServer } from "../src/mcp.js";
import { applicationDataDir, createService } from "../src/runtime.js";
import { buildApp } from "../src/server.js";
import { FreedomService } from "../src/service.js";

interface ToolAnswer {
  ok: boolean;
  // Each tool returns its own record, checked by the test that calls it.
  data: Record<string, unknown> & { id: string; items: unknown[] };
}

/** An MCP client connected to a server over the given journal. */
async function connect(service: FreedomService) {
  const server = createMcpServer(service);
  const client = new Client({ name: "adapter-test", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    call: async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args }))
        .structuredContent as unknown as ToolAnswer,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("application adapters", () => {
  let dir: string;
  let db: Sqlite;
  let service: FreedomService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "freedom-adapters-"));
    db = openDatabase(join(dir, "app.sqlite"));
    service = new FreedomService(db, dir);
  });

  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("resolves the configured data directory and creates a service", () => {
    const previous = process.env.FREEDOM_DATA_DIR;
    process.env.FREEDOM_DATA_DIR = dir;
    expect(applicationDataDir()).toBe(dir);
    const created = createService();
    expect(created.listDisturbances({}).items).toEqual([]);
    (created as unknown as { db: Sqlite }).db.close();
    delete process.env.FREEDOM_DATA_DIR;
    expect(applicationDataDir()).toMatch(/freedom-goblin$/);
    if (previous !== undefined) process.env.FREEDOM_DATA_DIR = previous;
  });

  it("keeps independent HTTP captures without retry keys separate", async () => {
    const app = buildApp(service);
    try {
      for (const title of ["First", "Second"]) {
        const response = await app.inject({
          method: "POST",
          url: "/api/disturbances",
          payload: { data: { title } },
        });
        expect(response.statusCode).toBe(200);
        expect(response.json().data.record.title).toBe(title);
      }
      const response = await app.inject({
        method: "POST",
        url: "/api/disturbances",
        payload: { data: { title: "Fixture" }, idempotency_key: 123 },
      });
      expect(response.statusCode).toBe(400);
      expect(service.listDisturbances().items).toHaveLength(2);
    } finally {
      await app.close();
    }
  });

  it("serves mutations, filters, lifecycle operations, and errors over HTTP", async () => {
    const app = buildApp(service);
    const request = (options: InjectOptions) => app.inject(options);

    expect(
      (
        await request({
          method: "GET",
          url: "/api/disturbances",
          headers: { host: "attacker.example:4317" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await request({
          method: "GET",
          url: "/api/disturbances",
          headers: { host: "127.0.0.1:4317" },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await request({
          method: "POST",
          url: "/api/disturbances",
          headers: { origin: "https://example.com" },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    const created = await request({
      method: "POST",
      url: "/api/disturbances",
      payload: {
        data: { raw_note: "HTTP moment", intensity: 2 },
        idempotency_key: "http-1",
      },
    });
    const disturbance = created.json().data.record as { id: string };
    expect(created.statusCode).toBe(200);
    expect(
      (await request({ method: "GET", url: "/api/disturbances" })).json().data
        .items,
    ).toHaveLength(1);
    expect(
      (
        await request({
          method: "GET",
          url: `/api/disturbances/${disturbance.id}`,
        })
      ).json().data.raw_note,
    ).toBe("HTTP moment");
    expect(
      (
        await request({
          method: "GET",
          url: "/api/unfinished?statuses=inbox&intensity=2&include_snoozed=false&limit=1&tag=missing&start=2026-01-01T00%3A00%3A00Z&end=2027-01-01T00%3A00%3A00Z&pattern_id=00000000-0000-4000-8000-000000000099",
        })
      ).json().data.items,
    ).toHaveLength(0);
    expect(
      (
        await request({
          method: "GET",
          url: "/api/disturbances?statuses=inbox&intensity=2&include_snoozed=true&tag=work&start=2026-01-01T00%3A00%3A00Z&end=2027-01-01T00%3A00%3A00Z&limit=1",
        })
      ).json().data.items,
    ).toHaveLength(0);
    await request({
      method: "PATCH",
      url: `/api/disturbances/${disturbance.id}`,
      payload: { title: "Updated" },
    });
    await request({
      method: "POST",
      url: `/api/disturbances/${disturbance.id}/snooze`,
      payload: { snoozed_until: null },
    });
    const started = await request({
      method: "POST",
      url: `/api/disturbances/${disturbance.id}/start`,
      payload: { idempotency_key: "start-http" },
    });
    const session = started.json().data as { id: string };
    await request({
      method: "PATCH",
      url: `/api/sessions/${session.id}`,
      payload: {
        current_step: 2,
        answers: ["plain", null, null, null, null],
      },
    });
    expect(
      (
        await request({
          method: "GET",
          url: `/api/sessions?disturbance_id=${disturbance.id}&status=draft&limit=1`,
        })
      ).json().data.items,
    ).toHaveLength(1);
    await request({
      method: "POST",
      url: `/api/sessions/${session.id}/complete`,
      payload: { confirmed: true, idempotency_key: "complete-http" },
    });
    expect(
      (await request({ method: "GET", url: "/api/sessions" })).json().data
        .items,
    ).toHaveLength(1);
    const other = (
      await request({
        method: "POST",
        url: "/api/disturbances",
        payload: {
          data: { raw_note: "Close me" },
          idempotency_key: "http-2",
        },
      })
    ).json().data.record as { id: string };
    await request({
      method: "POST",
      url: `/api/disturbances/${other.id}/start`,
    });
    await request({
      method: "POST",
      url: `/api/disturbances/${other.id}/close`,
    });
    const abandonedItem = (
      await request({
        method: "POST",
        url: "/api/disturbances",
        payload: {
          data: { raw_note: "Abandon me" },
          idempotency_key: "http-3",
        },
      })
    ).json().data.record as { id: string };
    const abandonedSession = (
      await request({
        method: "POST",
        url: `/api/disturbances/${abandonedItem.id}/start`,
        payload: {},
      })
    ).json().data as { id: string };
    await request({
      method: "POST",
      url: `/api/sessions/${abandonedSession.id}/abandon`,
      payload: {},
    });

    const pattern = (
      await request({
        method: "POST",
        url: "/api/patterns",
        payload: { name: "Armor", idempotency_key: "pattern-http" },
      })
    ).json().data as { id: string };
    expect(
      (
        await request({
          method: "POST",
          url: "/api/patterns",
          payload: { name: "No key" },
        })
      ).statusCode,
    ).toBe(200);
    await request({
      method: "PATCH",
      url: `/api/patterns/${pattern.id}`,
      payload: { description: "Named" },
    });
    expect(
      (await request({ method: "GET", url: "/api/patterns?limit=1" })).json()
        .data.items,
    ).toHaveLength(1);
    await request({ method: "DELETE", url: `/api/patterns/${pattern.id}` });
    const quality = (
      await request({
        method: "POST",
        url: "/api/qualities",
        payload: { name: "Courage", idempotency_key: "quality-http" },
      })
    ).json().data as { id: string };
    expect(
      (
        await request({
          method: "POST",
          url: "/api/qualities",
          payload: { name: "No key" },
        })
      ).statusCode,
    ).toBe(200);
    await request({
      method: "PATCH",
      url: `/api/qualities/${quality.id}`,
      payload: { description: "Open" },
    });
    expect(
      (await request({ method: "GET", url: "/api/qualities?limit=1" })).json()
        .data.items,
    ).toHaveLength(1);
    await request({ method: "DELETE", url: `/api/qualities/${quality.id}` });
    expect(
      (
        await request({
          method: "POST",
          url: "/api/export",
          payload: { format: "json" },
        })
      ).json().data.path,
    ).toMatch(/freedom-/);
    expect(
      (await request({ method: "GET", url: "/api/disturbances/not-found" }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await request({
          method: "POST",
          url: "/api/delete-all",
          payload: { confirmation: "wrong" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await request({
          method: "POST",
          url: "/api/disturbances",
          payload: {
            data: { raw_note: "changed" },
            idempotency_key: "http-1",
          },
        })
      ).statusCode,
    ).toBe(409);
    await request({
      method: "DELETE",
      url: `/api/disturbances/${disturbance.id}`,
    });
    await app.close();
  });

  it("exposes and executes the MCP tool surface in process", async () => {
    const server = createMcpServer(service);
    const client = new Client({ name: "adapter-test", version: "1.0.0" });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const call = async (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args });

    expect((await client.listTools()).tools.length).toBeGreaterThanOrEqual(29);
    const created = await call("freedom_create_disturbance", {
      idempotency_key: "mcp-adapter-1",
      raw_note: "MCP moment",
    });
    const disturbance = (
      created.structuredContent as { data: { record: { id: string } } }
    ).data.record;
    await call("freedom_get_disturbance", { id: disturbance.id });
    await call("freedom_update_disturbance", {
      id: disturbance.id,
      patch: { title: "MCP title" },
    });
    await call("freedom_list_disturbances", { limit: 10 });
    await call("freedom_list_unfinished", {
      limit: 10,
      include_snoozed: false,
    });
    await call("freedom_snooze_disturbance", {
      id: disturbance.id,
      snoozed_until: null,
    });

    const patternResult = await call("freedom_create_pattern", {
      idempotency_key: "mcp-pattern",
      name: "Armor",
      notes: "Mine",
    });
    const pattern = (
      patternResult.structuredContent as { data: { id: string } }
    ).data;
    const qualityResult = await call("freedom_create_quality", {
      idempotency_key: "mcp-quality",
      name: "Courage",
      practices: "Pause",
    });
    const quality = (
      qualityResult.structuredContent as { data: { id: string } }
    ).data;
    await call("freedom_get_pattern", { id: pattern.id });
    await call("freedom_update_pattern", {
      id: pattern.id,
      patch: { description: "Observed" },
    });
    await call("freedom_list_patterns", { limit: 10, include_archived: true });
    await call("freedom_get_quality", { id: quality.id });
    await call("freedom_update_quality", {
      id: quality.id,
      patch: { description: "Open" },
    });
    await call("freedom_list_qualities", { limit: 10, include_archived: true });
    await call("freedom_link_pattern", {
      disturbance_id: disturbance.id,
      pattern_id: pattern.id,
      note: "noticed",
    });
    await call("freedom_unlink_pattern", {
      disturbance_id: disturbance.id,
      pattern_id: pattern.id,
    });

    const startResult = await call("freedom_start_repatterning", {
      disturbance_id: disturbance.id,
      idempotency_key: "mcp-start",
    });
    const session = (startResult.structuredContent as { data: { id: string } })
      .data;
    await call("freedom_update_repatterning", {
      id: session.id,
      patch: {
        current_step: 2,
        answers: ["plain", null, null, null, null],
      },
    });
    await call("freedom_get_repatterning", { id: session.id });
    await call("freedom_list_repatterning_sessions", { limit: 10 });
    await call("freedom_link_quality", {
      quality_id: quality.id,
      session_id: session.id,
      note: "available",
    });
    await call("freedom_unlink_quality", {
      quality_id: quality.id,
      session_id: session.id,
    });
    await call("freedom_link_quality", {
      quality_id: quality.id,
      pattern_id: pattern.id,
    });
    await call("freedom_unlink_quality", {
      quality_id: quality.id,
      pattern_id: pattern.id,
    });
    await call("freedom_complete_repatterning", {
      id: session.id,
      confirmed: true,
      idempotency_key: "mcp-complete",
    });
    const linkAttachment = await call("freedom_add_attachment", {
      disturbance_id: disturbance.id,
      label: "link",
      url: "https://example.com",
    });
    await call("freedom_delete_attachment", {
      id: (linkAttachment.structuredContent as { data: { id: string } }).data
        .id,
    });
    const managedAttachment = await call("freedom_add_attachment", {
      disturbance_id: disturbance.id,
      label: "file",
      content_base64: Buffer.from("private").toString("base64"),
      filename: "private.txt",
      media_type: "text/plain",
    });
    await call("freedom_delete_attachment", {
      id: (managedAttachment.structuredContent as { data: { id: string } }).data
        .id,
    });
    const invalidAttachment = await call("freedom_add_attachment", {
      disturbance_id: disturbance.id,
      label: "invalid",
      content_base64: Buffer.from("private").toString("base64"),
    });
    expect((invalidAttachment.structuredContent as { ok: boolean }).ok).toBe(
      false,
    );
    await call("freedom_export_data", { format: "json" });
    const invalid = await call("freedom_get_disturbance", {
      id: "00000000-0000-4000-8000-000000000000",
    });
    expect((invalid.structuredContent as { ok: boolean }).ok).toBe(false);
    await call("freedom_delete_quality", { id: quality.id });
    await call("freedom_delete_pattern", { id: pattern.id });
    await call("freedom_delete_repatterning", { id: session.id });
    await call("freedom_delete_disturbance", { id: disturbance.id });
    const closeResult = await call("freedom_create_disturbance", {
      idempotency_key: "mcp-close-item",
      raw_note: "Close over MCP",
    });
    const closeItem = (
      closeResult.structuredContent as { data: { record: { id: string } } }
    ).data.record;
    await call("freedom_close_disturbance", { id: closeItem.id });
    const abandonResult = await call("freedom_create_disturbance", {
      idempotency_key: "mcp-abandon-item",
      raw_note: "Abandon over MCP",
    });
    const abandonItem = (
      abandonResult.structuredContent as { data: { record: { id: string } } }
    ).data.record;
    const abandonStart = await call("freedom_start_repatterning", {
      disturbance_id: abandonItem.id,
      idempotency_key: "mcp-abandon-start",
    });
    const abandonSession = (
      abandonStart.structuredContent as { data: { id: string } }
    ).data;
    await call("freedom_abandon_repatterning", {
      id: abandonSession.id,
      idempotency_key: "mcp-abandon",
    });
    await call("freedom_delete_all_data", {
      confirmation: "DELETE_ALL_USER_DATA",
    });
    await client.close();
    await server.close();
  });

  it("keeps parts and their trailheads over MCP", async () => {
    const { call, close } = await connect(service);
    const item = service.createDisturbance(
      { raw_note: "Missed the bus" },
      "mcp-part-item",
    ).record;

    const { data: part } = await call("freedom_create_part", {
      idempotency_key: "mcp-part",
      job: "keeps me on time",
    });
    const ids = { disturbance_id: item.id, part_id: part.id };
    await call("freedom_update_part", {
      id: part.id,
      patch: { name: "The Planner" },
    });
    await call("freedom_link_part", { ...ids, note: "tight jaw" });
    expect(
      (
        await call("freedom_decline_part_names", {
          part_id: part.id,
          names: ["Clock"],
        })
      ).data.declined_names,
    ).toEqual(["Clock"]);
    expect(
      (
        await call("freedom_invite_part_name", {
          part_id: part.id,
          guesses: ["clock", "Night Watch"],
        })
      ).data.offers,
    ).toEqual(["Night Watch"]);

    expect(await call("freedom_get_part", { id: part.id })).toMatchObject({
      ok: true,
      data: {
        name: "The Planner",
        trailheads: [{ disturbance_id: item.id, note: "tight jaw" }],
      },
    });
    expect((await call("freedom_list_parts", {})).data.items).toHaveLength(1);
    expect(
      (await call("freedom_list_disturbances", { part_id: part.id })).data
        .items,
    ).toHaveLength(1);
    expect((await call("freedom_unlink_part", ids)).data).toEqual({
      unlinked: true,
    });
    expect((await call("freedom_delete_part", { id: part.id })).ok).toBe(true);
    await close();
  });

  it("lets read-only accounts call exactly the read-only tools", async () => {
    const { client, close } = await connect(service);
    const dockerfile = await readFile("Dockerfile", "utf8");
    const allowed = /WORKSHOP_READ_TOOLS="([^"]+)"/.exec(dockerfile)![1]!;

    const { tools } = await client.listTools();
    const readOnly = tools
      .filter((tool) => tool.annotations?.readOnlyHint)
      .map((tool) => tool.name);

    expect(allowed.split(",").sort()).toEqual(readOnly.sort());
    await close();
  });

  it("guides an IFS reflection over MCP and shows its list first", async () => {
    const { call, close } = await connect(service);
    const item = service.createDisturbance(
      { raw_note: "Missed the bus" },
      "mcp-ifs-item",
    ).record;
    const start = { disturbance_id: item.id, framework: "ifs" };

    const refused = await call("freedom_start_repatterning", {
      ...start,
      idempotency_key: "too-soon",
    });
    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "CONFLICT",
        field: "parts_work_reviewed",
        message: expect.stringContaining("trained therapist"),
      },
    });

    const { data: session } = await call("freedom_start_repatterning", {
      ...start,
      parts_work_reviewed: true,
      idempotency_key: "ready",
    });
    expect(session).toMatchObject({
      framework: "ifs",
      notice: expect.stringContaining("isn't therapy"),
      guide: { prompt: expect.stringContaining("EXILES: GO CAREFULLY") },
    });

    const part = service.parts.create({ job: "hides", role: "exile" });
    const { data: saved } = await call("freedom_update_repatterning", {
      id: session.id,
      patch: { part_id: part.id, current_step: 2 },
    });
    expect(saved).toMatchObject({
      caution: expect.stringContaining("which part looks after it"),
      guide: { current_step: { step: "Find" } },
    });
    expect(saved.guide).not.toHaveProperty("prompt");
    const resumed = await call("freedom_get_repatterning", { id: session.id });
    expect(resumed.data.guide).toHaveProperty("prompt");

    service.finishSession(session.id, "completed", true);
    const done = await call("freedom_get_repatterning", { id: session.id });
    expect(done.data).not.toHaveProperty("guide");
    await close();
  });

  it("starts an IFS reflection over HTTP and checks the request", async () => {
    const app = buildApp(service);
    const item = service.createDisturbance({ title: "Bus" }, "http-ifs").record;
    const start = (payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: `/api/disturbances/${item.id}/start`,
        payload,
      });
    try {
      expect((await start({ framework: "legacy_six" })).statusCode).toBe(400);
      const refused = await start({ framework: "ifs" });
      expect(refused.statusCode).toBe(409);
      expect(refused.json().error.field).toBe("parts_work_reviewed");
      const started = await start({
        framework: "ifs",
        parts_work_reviewed: true,
      });
      expect(started.json().data.framework).toBe("ifs");
    } finally {
      await app.close();
    }
  });

  it("reads preferences and suggests an approach over MCP", async () => {
    const { call, close } = await connect(service);
    const item = service.createDisturbance({ title: "Bus" }, "mcp-ask").record;

    const saved = await call("freedom_update_preferences", { approach: "ifs" });
    expect(saved.data.approach).toBe("ifs");
    expect((await call("freedom_get_preferences", {})).data).toEqual(
      saved.data,
    );
    const advice = await call("freedom_suggest_approach", {
      disturbance_id: item.id,
      wants: "aware",
    });
    expect(advice.data.suggestion).toBe("aware");
    await close();
  });
});
