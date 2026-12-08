import Fastify from "fastify";
import { DomainError } from "./domain.js";
import { createService } from "./runtime.js";

const app = Fastify({ logger: false, bodyLimit: 1_000_000 });
const service = createService();
app.addHook("onRequest", async (request, reply) => {
  if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
    const origin = request.headers.origin;
    if (
      origin &&
      !["http://127.0.0.1:5173", "http://localhost:5173"].includes(origin)
    ) {
      await reply.code(403).send({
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
app.get("/api/disturbances", async (request) =>
  ok(
    service.listDisturbances({
      ...queryOptions(request.query as Record<string, unknown>),
      ...(() => {
        const q = request.query as Record<string, unknown>;
        return {
          ...(typeof q.statuses === "string"
            ? { statuses: q.statuses.split(",") }
            : {}),
          ...(typeof q.intensity === "string"
            ? { intensity: Number(q.intensity) }
            : {}),
          ...(typeof q.include_snoozed === "string"
            ? { include_snoozed: q.include_snoozed === "true" }
            : {}),
          ...(typeof q.tag === "string" ? { tag: q.tag } : {}),
        };
      })(),
    }),
  ),
);
app.post("/api/disturbances", async (request) => {
  const body = request.body as Record<string, unknown>;
  return ok(service.createDisturbance(body.data, String(body.idempotency_key)));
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
      ...queryOptions(request.query as Record<string, unknown>),
      ...((request.query as Record<string, unknown>).include_snoozed === "true"
        ? { include_snoozed: true }
        : {}),
      unfinished: true,
    }),
  ),
);
app.post("/api/disturbances/:id/start", async (request) =>
  ok(service.startSession((request.params as { id: string }).id)),
);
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
    service.updateSession((request.params as { id: string }).id, request.body),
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
app.post("/api/patterns", async (request) =>
  ok(service.createLibrary("pattern", request.body)),
);
app.get("/api/qualities", async (request) => {
  const q = request.query as { cursor?: string; limit?: number };
  return ok(service.listLibrary("quality", true, q.limit, q.cursor));
});
app.post("/api/qualities", async (request) =>
  ok(service.createLibrary("quality", request.body)),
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
await app.listen({
  host: "127.0.0.1",
  port: Number(process.env.FREEDOM_PORT ?? 4317),
});
