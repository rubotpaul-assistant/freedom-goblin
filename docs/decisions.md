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
- **When a moment was completed.** A finished reflection stores its own time, so an integrated moment keeps that date through later edits and archiving. Closing stores no time. The history uses the closed moment's last change instead, and once the moment has been edited or archived, the last change is no longer the closing, so it falls back to the last finished reflection, or gives no date. Snoozing a closed moment or taking it back out of the archive leaves no trace of its own, so either one moves the date.

## IFS mode (2026-12-24)

A disturbance in the Freedom Log sense and a trailhead in the Internal Family Systems (IFS) sense are treated as the same thing: a moment that points to something inside. The person can stay with the feeling (AWARE) or follow it to a part (IFS).

### What the sources support

Read on 2026-12-24, or in stored copies from that month.

- **Protectors come first, at their pace.** The [IFS Institute's model outline](https://ifs-institute.com/resources/articles/internal-family-systems-model-outline) works with protective parts before exiles, respects their concerns, and lists working with an exile before the system is ready as a common mistake.
- **Going around protectors can backfire.** Schwartz describes clients "backlashing" after early sessions that skipped them, and says he wants someone in the room for his own exiles ([Sounds True interview](https://www.soundstrue.com/a/resources/transcript/no-bad-parts/?print=print)).
- **The order of the questions.** Find, focus, flesh out, feel toward, befriend, fears is the usual sequence for a protector ([Frank Anderson, PESI](https://www.pesi.com/blogs/6-step-ifs-process-to-jumpstart-healing/)).
- **A trailhead is any reaction that shows a part wants attention**, whether emotion, thought, image, sensation or behavior ([worksheet made with Schwartz, Insight Timer](https://insighttimer.com/therapists/worksheet/ifs-trailheads-how-to-find-and-explore-your-inner-parts)).
- **Names come from the person and can change** as a part is better known ([Psychotherapy Networker](https://www.psychotherapynetworker.org/article/ifs-made-simple-for-clients/)).
- **The evidence is thin and some people are at risk.** A [Society for the Advancement of Psychotherapy article](https://www.societyforpsychotherapy.org/internal-family-systems-exploring-its-problematic-popularity/) calls the evidence base strikingly small and raises concerns about psychosis, dissociation, false memories, labels such as "firefighter", and unsupervised use.
- **Exile work and unburdening belong with a therapist**, while getting to know protectors is reasonable alone for many people ([Annie Wright, LMFT](https://anniewright.com/parts-work-without-therapist/)).

### What is this project's own choice

- **The questions** follow the practice in the APTITUDE course's Green stage chapter on IFS, by the same owner. The eight steps, the guidance text and its examples are original wording.
- **Reflections end at asking permission.** The full IFS workflow goes on to witnessing and unburdening an exile. This one does not guide that. A part marked as an exile can be kept in the library, and choosing it in a reflection adds a caution to the guidance.
- **The therapist list comes first.** A first IFS reflection is refused until it has been read. No answer is stored, and an earlier IFS reflection is the only record that it was shown.
- **The guidance travels in tool results.** The server calls no model, and the hosted gateway forwards only `initialize`, tool calls and the dashboard page, so MCP prompts would never arrive. The whole prompt is sent when a reflection starts or resumes, and the notes for one step after each save. An assistant may still not follow it. The limits that must hold are therefore in code where they can be: the therapist list, the notice, the last step, and which names may be offered.
- **Choosing an approach** is a fixed order that can be read and tested in `src/approach.ts`: overwhelm, then what the person asks for now, then an open draft, then the strongest moments, then the saved preference, then signs of a part. Signals from the conversation are never stored, and a habit is never turned into a preference.
- **The server writes no names.** An assistant drafts guesses from the person's words, and `src/naming.ts` decides which may be offered.
- **Rolling back** past migration 5 leaves the new tables unused, but an older version would show an IFS reflection under AWARE's step names. Export first.

No endorsement by Richard Schwartz, the IFS Institute or any source above is claimed.
