# Freedom Goblin acceptance checklist

This checklist maps the product specification to observable verification. Results are filled in only after the command has run.

- [x] Rapid note-only capture persists after restart and validates timestamp/intensity (`tests/service.test.ts`).
- [x] Unfinished queue filters, ordering, and snooze expiry match the contract (`tests/service.test.ts`).
- [x] Reflection start reuses one draft; the database unique index enforces one draft per disturbance; one nullable answer per step saves/resumes exactly (five AWARE steps for new reflections, six questions for reflections saved before AWARE).
- [x] Complete, abandon, close, archive, restore, and deletion transitions are transactional (`tests/service.test.ts`).
- [x] Pattern and quality CRUD, revisions, explicit links, and unlinking work without inference.
- [x] Attachments reject arbitrary host paths; deletion removes managed files and metadata.
- [x] Disturbance creation replay is safe and changed payloads conflict.
- [x] Export JSON/CSV contains records and relationships; full deletion works.
- [x] UI supports capture, inbox, editor, reflection, libraries, history, safety help, and settings (`tests/e2e/app.spec.ts`).
- [x] HTTP and MCP call the same service/database; browser-origin mutation protection is implemented.
- [x] MCP discovery and representative calls pass through the official SDK stdio transport (`tests/mcp.test.ts`).
- [x] Private text is absent from application logs, URLs, telemetry, and external requests.
- [x] Attribution link was verified by HTTP fetch and displayed without claiming endorsement.
- [x] Parts can be saved unnamed, linked to disturbances as trailheads, revised, exported and deleted without deleting a disturbance (`tests/parts.test.ts`).
- [x] A name is invited with an open question first; declined, taken, repeated and role-word guesses are left out with a reason (`tests/naming.test.ts`).
- [x] An IFS reflection is refused until the therapist list has been read, carries its notice, and ends at permission; its guidance covers every step and keeps its safety wording (`tests/ifs.test.ts`).
- [x] Preferences and the moment choose between AWARE, IFS, resuming, asking and pausing in a fixed order, and store nothing about the moment (`tests/approach.test.ts`).
- [x] The browser app covers the same path against the real API (`tests/parts-ui.test.tsx`, `tests/e2e/app.spec.ts`).
- [x] Journals saved before each migration open unchanged (`tests/parts.test.ts`, `tests/ifs.test.ts`).
- [x] The Dockerfile's read-only tool list matches the tools' own annotations (`tests/adapters.test.ts`).
- [x] Final gate evidence is recorded below.

## Verification results

- `./scripts/check-all.sh`: pass on `9a1250047043fdc68d0eb21c0d2739058343f975` — lint, formatting, typecheck, 27 tests, 96.19% statements, 91.09% branches, build, and dependency audit.
- `npx vitest run tests/mcp.test.ts`: pass — official SDK discovery and calls over stdio.
- `npm run test:e2e`: four browser acceptance scenarios pass in GitHub Actions on `9a1250047043fdc68d0eb21c0d2739058343f975`. Local execution is blocked before test execution because this host lacks `libatk-1.0.so.0`; CI installs browser/system dependencies explicitly and is the authoritative browser gate.
- Codex review on `9a1250047043fdc68d0eb21c0d2739058343f975`: no major issues found.

## Baseline

On 2026-12-08, commit `df3285d` passed `./scripts/check-all.sh` with one Jest test. The repository contained only a Hello World scaffold; no product behavior existed.
