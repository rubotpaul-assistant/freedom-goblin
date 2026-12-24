import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";
import { DomainError, parseInput } from "./domain.js";
import { startableFrameworks } from "./reflection.js";
import { createService } from "./runtime.js";
import type { FreedomService } from "./service.js";

const startRequest = z.object({
  idempotency_key: z.string().min(1).max(200).optional(),
  framework: z.enum(startableFrameworks).optional(),
  parts_work_reviewed: z.boolean().optional(),
});

export function buildApp(service: FreedomService = createService()) {
  const app = Fastify({ logger: false, bodyLimit: 1_000_000 });
  app.addHook("onRequest", async (request, reply) => {
    const host = request.headers.host;
    if (
      !host ||
      !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host)
    ) {
      return reply.code(403).send({
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Non-local Host blocked",
          field: null,
        },
      });
    }
    if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
      const origin = request.headers.origin;
      if (
        origin &&
        !["http://127.0.0.1:5173", "http://localhost:5173"].includes(origin)
      ) {
        return reply.code(403).send({
          ok: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Cross-origin mutation blocked",
            field: null,
          },
        });
      }
    }
  });
  app.setErrorHandler((error, _request, reply) => {
    const domain =
      error instanceof DomainError
        ? error
        : new DomainError(
            "VALIDATION_ERROR",
            "The request could not be completed",
          );
    void reply
      .code(
        domain.code === "NOT_FOUND"
          ? 404
          : domain.code === "CONFLICT"
            ? 409
            : 400,
      )
      .send({
        ok: false,
        error: {
          code: domain.code,
          message: domain.message,
          field: domain.field,
        },
      });
  });
  const ok = (data: unknown) => ({ ok: true, data });
  const queryOptions = (query: Record<string, unknown>) => ({
    ...(typeof query.cursor === "string" ? { cursor: query.cursor } : {}),
    ...(typeof query.limit === "string" ? { limit: Number(query.limit) } : {}),
  });
  const disturbanceQueryOptions = (query: Record<string, unknown>) => ({
    ...queryOptions(query),
    ...(typeof query.statuses === "string"
      ? { statuses: query.statuses.split(",") }
      : {}),
    ...(typeof query.intensity === "string"
      ? { intensity: Number(query.intensity) }
      : {}),
    ...(typeof query.include_snoozed === "string"
      ? { include_snoozed: query.include_snoozed === "true" }
      : {}),
    ...(typeof query.tag === "string" ? { tag: query.tag } : {}),
    ...(typeof query.start === "string" ? { start: query.start } : {}),
    ...(typeof query.end === "string" ? { end: query.end } : {}),
    ...(typeof query.pattern_id === "string"
      ? { pattern_id: query.pattern_id }
      : {}),
    ...(typeof query.part_id === "string" ? { part_id: query.part_id } : {}),
  });
  app.get("/api/disturbances", async (request) =>
    ok(
      service.listDisturbances(
        disturbanceQueryOptions(request.query as Record<string, unknown>),
      ),
    ),
  );
  app.post("/api/disturbances", async (request) => {
    const body = request.body as Record<string, unknown>;
    const key = body.idempotency_key ?? randomUUID();
    if (typeof key !== "string" || key.length === 0 || key.length > 200)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Use a retry key between 1 and 200 characters",
        "idempotency_key",
      );
    return ok(service.createDisturbance(body.data, key));
  });
  app.get("/api/disturbances/:id", async (request) =>
    ok(service.getDisturbance((request.params as { id: string }).id)),
  );
  app.patch("/api/disturbances/:id", async (request) =>
    ok(
      service.updateDisturbance(
        (request.params as { id: string }).id,
        request.body,
      ),
    ),
  );
  app.delete("/api/disturbances/:id", async (request) =>
    ok(service.deleteDisturbance((request.params as { id: string }).id)),
  );
  app.get("/api/unfinished", async (request) =>
    ok(
      service.listDisturbances({
        ...disturbanceQueryOptions(request.query as Record<string, unknown>),
        unfinished: true,
      }),
    ),
  );
  app.post("/api/disturbances/:id/snooze", async (request) =>
    ok(
      service.snooze(
        (request.params as { id: string }).id,
        (request.body as { snoozed_until: string | null }).snoozed_until,
      ),
    ),
  );
  app.post("/api/disturbances/:id/start", async (request) => {
    const { idempotency_key, ...options } = parseInput(
      startRequest,
      request.body ?? {},
    );
    return ok(
      service.startSession(
        (request.params as { id: string }).id,
        idempotency_key,
        {
          framework: options.framework,
          partsWorkReviewed: options.parts_work_reviewed,
        },
      ),
    );
  });
  app.post("/api/disturbances/:id/close", async (request) =>
    ok(service.close((request.params as { id: string }).id)),
  );
  app.get("/api/sessions", async (request) => {
    const q = request.query as Record<string, unknown>;
    const options = queryOptions(q);
    return ok(
      service.listSessions(
        typeof q.disturbance_id === "string" ? q.disturbance_id : undefined,
        typeof q.status === "string" ? q.status : undefined,
        options.limit,
        options.cursor,
      ),
    );
  });
  app.patch("/api/sessions/:id", async (request) =>
    ok(
      service.updateSession(
        (request.params as { id: string }).id,
        request.body,
      ),
    ),
  );
  app.post("/api/sessions/:id/complete", async (request) => {
    const body = request.body as {
      confirmed?: boolean;
      idempotency_key?: string;
    };
    return ok(
      service.finishSession(
        (request.params as { id: string }).id,
        "completed",
        body.confirmed,
        body.idempotency_key,
      ),
    );
  });
  app.post("/api/sessions/:id/abandon", async (request) => {
    const body = request.body as { idempotency_key?: string };
    return ok(
      service.finishSession(
        (request.params as { id: string }).id,
        "abandoned",
        false,
        body.idempotency_key,
      ),
    );
  });
  app.get("/api/patterns", async (request) => {
    const q = request.query as { cursor?: string; limit?: number };
    return ok(service.listLibrary("pattern", true, q.limit, q.cursor));
  });
  app.post("/api/patterns", async (request) => {
    const { idempotency_key, ...input } = request.body as Record<
      string,
      unknown
    >;
    return ok(
      service.createLibrary("pattern", input, String(idempotency_key ?? "")),
    );
  });
  app.patch("/api/patterns/:id", async (request) =>
    ok(
      service.updateLibrary(
        "pattern",
        (request.params as { id: string }).id,
        request.body as Record<string, unknown>,
      ),
    ),
  );
  app.delete("/api/patterns/:id", async (request) =>
    ok(service.deleteLibrary("pattern", (request.params as { id: string }).id)),
  );
  app.get("/api/parts", async (request) => {
    const { limit, cursor } = queryOptions(
      request.query as Record<string, unknown>,
    );
    return ok(service.parts.list(true, limit, cursor));
  });
  app.post("/api/parts", async (request) => {
    const { idempotency_key, ...input } = request.body as Record<
      string,
      unknown
    >;
    return ok(service.parts.create(input, String(idempotency_key ?? "")));
  });
  app.patch("/api/parts/:id", async (request) =>
    ok(
      service.parts.update((request.params as { id: string }).id, request.body),
    ),
  );
  app.delete("/api/parts/:id", async (request) =>
    ok(service.parts.delete((request.params as { id: string }).id)),
  );
  app.get("/api/preferences", async () => ok(service.preferences.get()));
  app.patch("/api/preferences", async (request) =>
    ok(service.preferences.update(request.body)),
  );
  app.get("/api/qualities", async (request) => {
    const q = request.query as { cursor?: string; limit?: number };
    return ok(service.listLibrary("quality", true, q.limit, q.cursor));
  });
  app.post("/api/qualities", async (request) => {
    const { idempotency_key, ...input } = request.body as Record<
      string,
      unknown
    >;
    return ok(
      service.createLibrary("quality", input, String(idempotency_key ?? "")),
    );
  });
  app.patch("/api/qualities/:id", async (request) =>
    ok(
      service.updateLibrary(
        "quality",
        (request.params as { id: string }).id,
        request.body as Record<string, unknown>,
      ),
    ),
  );
  app.delete("/api/qualities/:id", async (request) =>
    ok(service.deleteLibrary("quality", (request.params as { id: string }).id)),
  );
  app.post("/api/export", async (request) =>
    ok(service.exportData((request.body as { format: "json" | "csv" }).format)),
  );
  app.post("/api/delete-all", async (request) =>
    ok(
      service.deleteAllData(
        (request.body as { confirmation: string }).confirmation,
      ),
    ),
  );
  return app;
}

export async function startServer(): Promise<void> {
  await buildApp().listen({
    host: "127.0.0.1",
    port: Number(process.env.FREEDOM_PORT ?? 4317),
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await startServer();
