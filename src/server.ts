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
app.get("/api/disturbances", async (request) =>
  ok(
    service.listDisturbances(
      request.query as Parameters<typeof service.listDisturbances>[0],
    ),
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
      ...(request.query as { cursor?: string; limit?: number }),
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
  const q = request.query as { disturbance_id?: string; status?: string };
  return ok(service.listSessions(q.disturbance_id, q.status));
});
app.patch("/api/sessions/:id", async (request) =>
  ok(
    service.updateSession((request.params as { id: string }).id, request.body),
  ),
);
app.post("/api/sessions/:id/complete", async (request) =>
  ok(
    service.finishSession(
      (request.params as { id: string }).id,
      "completed",
      (request.body as { confirmed?: boolean }).confirmed,
    ),
  ),
);
app.post("/api/sessions/:id/abandon", async (request) =>
  ok(service.finishSession((request.params as { id: string }).id, "abandoned")),
);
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
