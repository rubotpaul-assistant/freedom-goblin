# Decisions

- The browser app and local stdio MCP server are single-user. HTTP binds to `127.0.0.1`. The separate Workshop connector uses Creekmasons authorization and a per-account SQLite store on Railway.
- SQLite lives under `FREEDOM_DATA_DIR`, defaulting to `~/.local/share/freedom-goblin`. Managed attachments and exports live beside it.
- Domain services own validation, transactions, idempotency, and transitions. HTTP, MCP, and React are adapters over the same service.
- SQLite is not encrypted at rest. Data directories and artifacts use restrictive OS permissions where the platform honors them. Exports and backups outside the app remain the user's responsibility.
- IDs are UUIDs. Offset-bearing ISO 8601 input is stored in UTC. Effective time is separate from creation time. Reminders are out of scope.
- Private content is never logged. HTTP logging is disabled; errors contain content-free remedial messages. No model, analytics, or telemetry destination exists.
- Mutation requests with a foreign browser `Origin` are rejected. The server listens only on loopback and permits the two documented local Vite origins.
- MCP file attachments cannot read arbitrary paths. The MCP tool accepts HTTP(S) links and base64 file content; the service's file importer additionally confines reads to a caller-configured import root.
- Revisions retain prior values only for changed private fields and are purged with their owner. Clearing a text field therefore removes prior content from revisions when the owner is later deleted; no search index or cache exists.
- The verified attribution source is Scott Britton's public article at `https://blog.scottbritton.me/p/the-freedom-log-the-simple-most-transformative` (HTTP 200 and matching title verified 2026-12-08). No endorsement is claimed.
- Reflections follow AWARE: Acknowledge, Welcome, Accept, Replace, Experience. The prompts adapt the "Accept, Release and Replace" method in Scott Britton's public article at `https://scottbritton.me/writing/how-to-release-and-transform-the-patterns-that-shape-your-reality/` (read 2026-12-17); the AWARE ordering is the owner's, and release is folded into Accept. Each session stores its `framework`. Sessions saved before AWARE are migrated as `legacy_six` and keep the six earlier questions, so their answers stay readable and editable. No endorsement is claimed.
