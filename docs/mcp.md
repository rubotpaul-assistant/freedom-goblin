# MCP reference

Successful operations return `{ok:true,data}` as structured MCP content. Domain failures return `{ok:false,error:{code,message,field}}`. SDK input-schema errors return MCP error content. IDs are UUIDs. Mutation tools marked with `idempotency_key` require a caller-generated retry key. List tools accept `limit` (50 default, 100 maximum) and `cursor`; disturbance order is `occurred_at,id`, sessions newest first, and libraries `name,id`. Timestamp ranges, when supplied, are inclusive start/exclusive end.

| Tool | Arguments and result |
| --- | --- |
| `freedom_create_disturbance` | `idempotency_key`, at least one of `title`/`raw_note`; optional offset-bearing `occurred_at`, intensity 0–4, tags. Returns saved disturbance. Example: `{idempotency_key:"cap-1",raw_note:"A hard moment"}`. |
| `freedom_get_disturbance` | `id`; returns saved record or `NOT_FOUND`. |
| `freedom_update_disturbance` | `id`, partial `patch`; status invokes lifecycle rules. Returns saved record. |
| `freedom_delete_disturbance` | `id`; destructive cascade, returns `{id,deleted:true}`. |
| `freedom_list_disturbances` | pagination plus optional statuses, intensity, tag, `pattern_id`, `part_id`; returns page. |
| `freedom_list_unfinished` | pagination, `include_snoozed=false`; returns inbox/ready/in-progress page. |
| `freedom_snooze_disturbance` | `id`, future offset timestamp or null; returns saved disturbance. |
| `freedom_close_disturbance` | `id`; abandons draft and closes, returning saved disturbance. |
| `freedom_create_pattern` / `freedom_create_quality` | `idempotency_key`, name, optional definition fields; returns saved user-authored record. |
| `freedom_get_pattern` / `freedom_get_quality` | `id`; returns record or `NOT_FOUND`. |
| `freedom_update_pattern` / `freedom_update_quality` | `id`, partial `patch`, including active/archived status; returns saved record. |
| `freedom_delete_pattern` / `freedom_delete_quality` | `id`; removes definition, revisions, and links, returning deletion receipt. |
| `freedom_list_patterns` / `freedom_list_qualities` | pagination, `include_archived=false`; returns name-ordered page. |
| `freedom_create_part` | `idempotency_key` and at least one of name, role (`protector`, `manager`, `firefighter`, `exile`), description, `body_location`, `looks_like`, `job`, `fears`, `wants_known`, `notes`. A part can be saved without a name. Returns the part with its trailheads. |
| `freedom_get_part` | `id`; returns the part and up to 20 trailheads, newest first. |
| `freedom_list_parts` | pagination, `include_archived=false`; returns name-ordered page, unnamed parts last. |
| `freedom_update_part` | `id`, partial `patch`, including active/archived status; returns the part. |
| `freedom_invite_part_name` | `part_id`, up to three `guesses` written from the person's words; returns `say_first`, `say_if_nothing_comes`, the `offers` that may be made, what was `left_out` and why, and `known_parts`. Saves nothing. |
| `freedom_decline_part_names` | `part_id`, `names`; remembers guesses the person turned down. Choosing one later takes it off the list. |
| `freedom_delete_part` | `id`; removes the part, its revisions and its trailhead links. Disturbances stay. |
| `freedom_link_part` / `freedom_unlink_part` | disturbance ID, part ID, optional note for link; marks or unmarks a trailhead. |
| `freedom_link_pattern` | disturbance ID, pattern ID, optional note; upserts explicit unique link. |
| `freedom_unlink_pattern` | disturbance ID, pattern ID; `NO_MATCH` if absent. |
| `freedom_link_quality` / `freedom_unlink_quality` | quality ID and exactly one session ID or pattern ID, optional note for link. |
| `freedom_suggest_approach` | `disturbance_id` and optional `overwhelmed`, `wants` (`aware` or `ifs`), `notices_a_part`; returns `suggestion` (`aware`, `ifs`, `resume`, `ask` or `pause`), `because`, `caution`, both `options`, linked parts, preferences and, before a first IFS reflection, when to see a therapist instead. Stores nothing. |
| `freedom_get_preferences` | returns `approach` (`ask`, `aware`, `ifs`), `naming` (`offer`, `open`), `parts_show_up_as` (`body`, `image`, `voice`, `words` or null) and `notes`. |
| `freedom_update_preferences` | any of those fields; returns the saved preferences. |
| `freedom_start_repatterning` | disturbance ID, idempotency key, optional `framework` (`aware` or `ifs`; left out, the saved approach, and `aware` when that is `ask`); creates/reuses one draft and returns it with its `framework` and `steps`. A first `ifs` reflection also needs `parts_work_reviewed:true`, set once the person has read when to see a therapist instead; without it the call returns `CONFLICT` with that list. `ifs` drafts come with a `notice` to say first, a `caution` while the chosen part is marked as an exile, and a `guide` for the assistant. Asking for a different framework than the open draft's is a `CONFLICT`. |
| `freedom_update_repatterning` | session `id`, partial patch with `current_step`, `answers` (one nullable entry per step: five for `aware`, eight for `ifs`, six for `legacy_six`), desired action, or, for `ifs`, `part_id`. Setting a part marks the disturbance as a trailhead to it. The reply to an `ifs` patch carries notes for the current step. |
| `freedom_get_repatterning` | session `id`; returns exact saved draft/history. An open `ifs` draft includes its whole guide. |
| `freedom_complete_repatterning` | session `id`, `confirmed:true`, idempotency key; completes and integrates atomically. |
| `freedom_abandon_repatterning` | session `id`, idempotency key; retains answers and returns disturbance to ready. |
| `freedom_delete_repatterning` | session `id`; deletes it and repairs disturbance state per contract. |
| `freedom_list_repatterning_sessions` | pagination, optional disturbance ID/status; returns history. |
| `freedom_add_attachment` | Disturbance ID, label and either an HTTP(S) URL or `content_base64` with `filename` and `media_type`. Returns attachment metadata. The local file limit is 5 MB decoded. The Workshop limits the entire JSON request to 256 KiB, including base64 and tool arguments. |
| `freedom_delete_attachment` | attachment `id`; deletes metadata and managed file, returning receipt. |
| `freedom_export_data` | `format` is `json` or `csv`; Local stdio returns a directory path containing records and managed attachments. Workshop returns records and attachment metadata inline. Hosted file bytes are not included. |
| `freedom_show_dashboard` | none; returns the dashboard object itself, without the `{ok,data}` wrapper: counts and up to 20 titles each of open and checked-off moments, newest first. Snoozed moments are left out. The text has counts and a link, no titles. Failures also set `isError`. `ui://freedom-goblin/dashboard.html` draws it. |
| `freedom_show_history` | none; for the dashboard page only (`_meta.ui.visibility` is `["app"]`). Returns moments integrated or closed in the past 365 days, newest first: a title and `at`, when it was completed, for up to 200, plus `total`. `at` is null when a later change to a closed moment replaced the time it was closed. The text names no titles. Failures also set `isError`. |
| `freedom_delete_all_data` | exact `confirmation:"DELETE_ALL_USER_DATA"`; destructive, returns timestamped receipt. |

Example call: `freedom_start_repatterning({disturbance_id:"…",idempotency_key:"start-2026-12-08-1"})`. Validation failures use `VALIDATION_ERROR`; bad transitions and changed idempotency payloads use `CONFLICT`; missing records use `NOT_FOUND`; absent links use `NO_MATCH`; rejected file access uses `UNAUTHORIZED`.

## Workshop operation

The remote connector has 17 read tools and 30 write tools before the gateway filters by the account's scopes. Use the root Dockerfile and mount a persistent Railway volume at `/data` with one replica. The gateway listens on `PORT` and serves `/healthz`. Configure the Creekmasons `CLERK_ISSUER` and the product's matching private `WORKSHOP_SERVICE_KEY`. Set `CREEKMASONS_PRIVATE_ORIGIN` to the account service's HTTPS origin when that service runs outside this Railway environment; left unset, the gateway calls `creekmasons-auth` on the private network. Plain HTTP is accepted only for a `*.railway.internal` address, because the token and the service key travel on that connection. Each call is authorized by the private Creekmasons service before a tool runs in the account's own data directory.

Cloudflare serves both the Workshop MCP endpoint and its OAuth protected-resource metadata at `/.well-known/oauth-protected-resource/workshop/freedom-goblin/mcp`.
