import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import {
  dashboard,
  description as dashboardDescription,
  pageHtml,
  pageType,
  pageUri,
  summary,
} from "./dashboard.js";
import {
  approachPreferences,
  DomainError,
  namingPreferences,
  partRoles,
  partSenses,
  type Session,
} from "./domain.js";
import {
  description as historyDescription,
  history,
  summary as historySummary,
} from "./history.js";
import { identity, instructions } from "./identity.js";
import { guideFor } from "./ifs-guide.js";
import {
  describeSteps,
  reflectionSteps,
  startableFrameworks,
} from "./reflection.js";
import { maxNameGuesses } from "./naming.js";
import { createService } from "./runtime.js";
import type { FreedomService } from "./service.js";

export function createMcpServer(service: FreedomService = createService()) {
  const server = new McpServer(
    { name: "freedom-goblin", version: "0.1.0", ...identity },
    { instructions },
  );
  const hosted = Boolean(process.env.WORKSHOP_DATA_DIR);
  const id = z.string().uuid(),
    key = z.string().min(1).max(200);
  const page = {
    limit: z.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  };
  const result = (value: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value as Record<string, unknown>,
  });
  const failure = (error: unknown) => {
    const e =
      error instanceof DomainError
        ? error
        : new DomainError(
            "VALIDATION_ERROR",
            "The operation could not be completed",
          );
    return result({
      ok: false,
      error: { code: e.code, message: e.message, field: e.field },
    });
  };
  const run = (fn: () => unknown) => {
    try {
      return result({ ok: true, data: fn() });
    } catch (error) {
      return failure(error);
    }
  };
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  };
  const destructive = {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  };
  const awareSteps = describeSteps(reflectionSteps.aware);
  /** Add the guidance an IFS reflection needs; the whole of it, or one step. */
  const guided = (session: Session, whole: boolean) => {
    const guide = guideFor(session, service.preferences.get(), whole);
    return guide ? { ...session, guide } : session;
  };
  server.registerTool(
    "freedom_create_disturbance",
    {
      title: "Log a disturbance",
      description:
        "Capture a disturbance locally. Requires a title or raw note; creates no reflection.",
      inputSchema: {
        idempotency_key: key,
        title: z.string().nullable().optional(),
        raw_note: z.string().nullable().optional(),
        occurred_at: z.string().optional(),
        intensity: z.number().int().min(0).max(4).nullable().optional(),
        context_tags: z.array(z.string()).optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        const { idempotency_key, ...input } = a;
        return service.createDisturbance(input, idempotency_key);
      }),
  );
  server.registerTool(
    "freedom_get_disturbance",
    {
      title: "Open a disturbance",
      description: "Get one disturbance and its current lifecycle state.",
      inputSchema: { id },
      annotations: read,
    },
    (a) => run(() => service.getDisturbance(a.id)),
  );
  server.registerTool(
    "freedom_update_disturbance",
    {
      title: "Edit a disturbance",
      description:
        "Patch disturbance content or invoke a validated status transition.",
      inputSchema: { id, patch: z.record(z.string(), z.unknown()) },
      annotations: write,
    },
    (a) => run(() => service.updateDisturbance(a.id, a.patch)),
  );
  server.registerTool(
    "freedom_delete_disturbance",
    {
      title: "Delete a disturbance",
      description:
        "Permanently delete a disturbance and owned sessions, links, revisions, and attachments.",
      inputSchema: { id },
      annotations: destructive,
    },
    (a) => run(() => service.deleteDisturbance(a.id)),
  );
  server.registerTool(
    "freedom_list_disturbances",
    {
      title: "Browse disturbances",
      description: "List history ordered by occurred_at then ID.",
      inputSchema: {
        ...page,
        statuses: z.array(z.string()).optional(),
        intensity: z.number().int().min(0).max(4).optional(),
        tag: z.string().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        pattern_id: id.optional(),
        part_id: id.optional(),
      },
      annotations: read,
    },
    (a) =>
      run(() =>
        service.listDisturbances(
          Object.fromEntries(
            Object.entries(a).filter(([, v]) => v !== undefined),
          ),
        ),
      ),
  );
  server.registerTool(
    "freedom_list_unfinished",
    {
      title: "List unfinished reflections",
      description:
        "List inbox, ready, and active reflection items, oldest first.",
      inputSchema: { ...page, include_snoozed: z.boolean().default(false) },
      annotations: read,
    },
    (a) =>
      run(() =>
        service.listDisturbances({
          ...Object.fromEntries(
            Object.entries(a).filter(([, v]) => v !== undefined),
          ),
          unfinished: true,
        }),
      ),
  );
  server.registerTool(
    "freedom_snooze_disturbance",
    {
      title: "Snooze a disturbance",
      description:
        "Hide an unfinished item until a future instant, or clear snooze with null.",
      inputSchema: { id, snoozed_until: z.string().nullable() },
      annotations: write,
    },
    (a) => run(() => service.snooze(a.id, a.snoozed_until)),
  );
  server.registerTool(
    "freedom_close_disturbance",
    {
      title: "Close without reflecting",
      description: "Close without reflection; abandons any active draft.",
      inputSchema: { id },
      annotations: write,
    },
    (a) => run(() => service.close(a.id)),
  );
  for (const type of ["pattern", "quality"] as const) {
    const prefix = type === "pattern" ? "pattern" : "quality";
    const libraryFields: Record<
      string,
      z.ZodOptional<z.ZodNullable<z.ZodString>>
    > = type === "pattern"
      ? {
          common_triggers: z.string().nullable().optional(),
          protective_purpose: z.string().nullable().optional(),
          notes: z.string().nullable().optional(),
        }
      : {
          embodiment_cues: z.string().nullable().optional(),
          practices: z.string().nullable().optional(),
        };
    server.registerTool(
      `freedom_create_${prefix}`,
      {
        title: `Add a ${type}`,
        description: `Create a user-authored ${type}.`,
        inputSchema: {
          idempotency_key: key,
          name: z.string().min(1),
          description: z.string().nullable().optional(),
          ...libraryFields,
        },
        annotations: write,
      },
      (a: {
        idempotency_key: string;
        name: string;
        description?: string | null | undefined;
        common_triggers?: string | null | undefined;
        protective_purpose?: string | null | undefined;
        notes?: string | null | undefined;
        embodiment_cues?: string | null | undefined;
        practices?: string | null | undefined;
      }) =>
        run(() => {
          const input: Record<string, unknown> = { ...a };
          const idempotencyKey = a.idempotency_key;
          delete input.idempotency_key;
          return service.createLibrary(type, input, idempotencyKey);
        }),
    );
    server.registerTool(
      `freedom_get_${prefix}`,
      {
        title: `Open a ${type}`,
        description: `Get a ${type}.`,
        inputSchema: { id },
        annotations: read,
      },
      (a) => run(() => service.getLibrary(type, a.id)),
    );
    server.registerTool(
      `freedom_update_${prefix}`,
      {
        title: `Edit a ${type}`,
        description: `Patch or archive a ${type}.`,
        inputSchema: { id, patch: z.record(z.string(), z.unknown()) },
        annotations: write,
      },
      (a) => run(() => service.updateLibrary(type, a.id, a.patch)),
    );
    server.registerTool(
      `freedom_delete_${prefix}`,
      {
        title: `Delete a ${type}`,
        description: `Permanently delete a ${type}, revisions, and links.`,
        inputSchema: { id },
        annotations: destructive,
      },
      (a) => run(() => service.deleteLibrary(type, a.id)),
    );
    server.registerTool(
      `freedom_list_${type === "quality" ? "qualities" : "patterns"}`,
      {
        title: type === "quality" ? "Browse qualities" : "Browse patterns",
        description: `List ${type} records by name.`,
        inputSchema: { ...page, include_archived: z.boolean().default(false) },
        annotations: read,
      },
      (a) =>
        run(() =>
          service.listLibrary(type, a.include_archived, a.limit, a.cursor),
        ),
    );
  }
  server.registerTool(
    "freedom_link_pattern",
    {
      title: "Link a pattern",
      description:
        "Explicitly link a disturbance and pattern; never infers a cause.",
      inputSchema: {
        disturbance_id: id,
        pattern_id: id,
        note: z.string().nullable().optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        service.linkPattern(a.disturbance_id, a.pattern_id, a.note);
        return { linked: true };
      }),
  );
  server.registerTool(
    "freedom_unlink_pattern",
    {
      title: "Unlink a pattern",
      description: "Remove an explicit disturbance-pattern link.",
      inputSchema: { disturbance_id: id, pattern_id: id },
      annotations: write,
    },
    (a) =>
      run(() => {
        service.unlinkPattern(a.disturbance_id, a.pattern_id);
        return { unlinked: true };
      }),
  );
  const partText = z.string().nullable().optional();
  server.registerTool(
    "freedom_create_part",
    {
      title: "Add a part",
      description:
        "Save a part the person has met, in their own words. A name is optional: a part can stay unnamed until one feels right. Record a role only when the person uses the word or agrees to it.",
      inputSchema: {
        idempotency_key: key,
        name: partText,
        role: z.enum(partRoles).nullable().optional(),
        description: partText,
        body_location: partText,
        looks_like: partText,
        job: partText,
        fears: partText,
        wants_known: partText,
        notes: partText,
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        const { idempotency_key, ...input } = a;
        return service.parts.create(input, idempotency_key);
      }),
  );
  server.registerTool(
    "freedom_get_part",
    {
      title: "Open a part",
      description:
        "Get one part and its trailheads, the disturbances that led to it, newest first.",
      inputSchema: { id },
      annotations: read,
    },
    (a) => run(() => service.parts.get(a.id)),
  );
  server.registerTool(
    "freedom_list_parts",
    {
      title: "Browse parts",
      description:
        "List the parts this person has met, by name, with unnamed parts last.",
      inputSchema: { ...page, include_archived: z.boolean().default(false) },
      annotations: read,
    },
    (a) => run(() => service.parts.list(a.include_archived, a.limit, a.cursor)),
  );
  server.registerTool(
    "freedom_update_part",
    {
      title: "Edit a part",
      description:
        "Patch what is known about a part, including its name, or archive it. Use the person's words; null clears a field.",
      inputSchema: { id, patch: z.record(z.string(), z.unknown()) },
      annotations: write,
    },
    (a) => run(() => service.parts.update(a.id, a.patch)),
  );
  server.registerTool(
    "freedom_invite_part_name",
    {
      title: "Invite a part's name",
      description:
        "Get the words to invite a name for a part: an open question first, then up to three gentle guesses if nothing comes. Write the guesses yourself from the person's own words about the part. Guesses they turned down before, names other parts have and role words are left out. Saves nothing.",
      inputSchema: {
        part_id: id,
        guesses: z.array(z.string().max(200)).max(maxNameGuesses).optional(),
      },
      annotations: read,
    },
    (a) => run(() => service.parts.inviteName(a.part_id, a.guesses)),
  );
  server.registerTool(
    "freedom_decline_part_names",
    {
      title: "Set name guesses aside",
      description:
        "Remember name guesses the person turned down for a part, so they are not offered again.",
      inputSchema: {
        part_id: id,
        names: z.array(z.string().min(1).max(200)).min(1).max(20),
      },
      annotations: write,
    },
    (a) => run(() => service.parts.declineNames(a.part_id, a.names)),
  );
  server.registerTool(
    "freedom_delete_part",
    {
      title: "Delete a part",
      description:
        "Permanently delete a part, its revisions and its trailhead links. The disturbances stay.",
      inputSchema: { id },
      annotations: destructive,
    },
    (a) => run(() => service.parts.delete(a.id)),
  );
  server.registerTool(
    "freedom_link_part",
    {
      title: "Mark a trailhead",
      description:
        "Mark a disturbance as a trailhead to a part, once the person has made that connection. Never infer it.",
      inputSchema: { disturbance_id: id, part_id: id, note: partText },
      annotations: write,
    },
    (a) => run(() => service.parts.link(a.disturbance_id, a.part_id, a.note)),
  );
  server.registerTool(
    "freedom_unlink_part",
    {
      title: "Unmark a trailhead",
      description: "Remove the link between a disturbance and a part.",
      inputSchema: { disturbance_id: id, part_id: id },
      annotations: write,
    },
    (a) =>
      run(() => {
        service.parts.unlink(a.disturbance_id, a.part_id);
        return { unlinked: true };
      }),
  );
  server.registerTool(
    "freedom_link_quality",
    {
      title: "Link a quality",
      description:
        "Explicitly link a quality to exactly one session or pattern.",
      inputSchema: {
        quality_id: id,
        session_id: id.optional(),
        pattern_id: id.optional(),
        note: z.string().nullable().optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        const target: { session_id?: string; pattern_id?: string } = {};
        if (a.session_id) target.session_id = a.session_id;
        if (a.pattern_id) target.pattern_id = a.pattern_id;
        service.linkQuality(a.quality_id, target, a.note);
        return { linked: true };
      }),
  );
  server.registerTool(
    "freedom_unlink_quality",
    {
      title: "Unlink a quality",
      description: "Remove an explicit quality link.",
      inputSchema: {
        quality_id: id,
        session_id: id.optional(),
        pattern_id: id.optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        const target: { session_id?: string; pattern_id?: string } = {};
        if (a.session_id) target.session_id = a.session_id;
        if (a.pattern_id) target.pattern_id = a.pattern_id;
        service.unlinkQuality(a.quality_id, target);
        return { unlinked: true };
      }),
  );
  server.registerTool(
    "freedom_suggest_approach",
    {
      title: "Suggest how to work with it",
      description:
        "Before starting a reflection, weigh the person's saved preference against how they are right now and get a suggestion with its reason: aware, ifs, resume, ask or pause. Pass only what they have shown or said in this conversation: overwhelmed, the framework they asked for (wants), or that they are speaking of a part of themselves (notices_a_part). It is a suggestion; they decide. Nothing you pass is stored.",
      inputSchema: {
        disturbance_id: id,
        overwhelmed: z.boolean().optional(),
        wants: z.enum(startableFrameworks).optional(),
        notices_a_part: z.boolean().optional(),
      },
      annotations: read,
    },
    (a) =>
      run(() => {
        const { disturbance_id, ...moment } = a;
        return service.suggestApproach(disturbance_id, moment);
      }),
  );
  server.registerTool(
    "freedom_get_preferences",
    {
      title: "Read preferences",
      description:
        "Get how this person likes to work: approach (ask, aware or ifs), whether to offer guesses at a part's name, how parts tend to show up for them, and their own notes on what helps.",
      inputSchema: {},
      annotations: read,
    },
    () => run(() => service.preferences.get()),
  );
  server.registerTool(
    "freedom_update_preferences",
    {
      title: "Change preferences",
      description:
        "Save a preference the person has stated. If you notice a habit, ask whether they want it saved; never save it on your own. Keep health details out of notes.",
      inputSchema: {
        approach: z.enum(approachPreferences).optional(),
        naming: z.enum(namingPreferences).optional(),
        parts_show_up_as: z.enum(partSenses).nullable().optional(),
        notes: z.string().max(2_000).nullable().optional(),
      },
      annotations: write,
    },
    (a) => run(() => service.preferences.update(a)),
  );
  server.registerTool(
    "freedom_start_repatterning",
    {
      title: "Start a reflection",
      description: `Start or reuse the one draft reflection for a disturbance. Two frameworks are available; use freedom_suggest_approach if you are unsure which. Left out, it follows their saved preference and otherwise aware. aware has five steps with one nullable answer each: ${awareSteps} ifs treats the disturbance as a trailhead and follows it to the part behind it, in eight IFS-informed steps that stay with protective parts. The returned session lists its framework and steps. An IFS session also returns a notice to say first and a guide on how to run it: follow the guide. This isn't therapy, and you are not a therapist. Before a first IFS reflection the person reads a short list of times to see a therapist instead; set parts_work_reviewed only once they have.`,
      inputSchema: {
        disturbance_id: id,
        idempotency_key: key,
        framework: z.enum(startableFrameworks).optional(),
        parts_work_reviewed: z.boolean().optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() =>
        guided(
          service.startSession(a.disturbance_id, a.idempotency_key, {
            framework: a.framework,
            partsWorkReviewed: a.parts_work_reviewed,
          }),
          true,
        ),
      ),
  );
  server.registerTool(
    "freedom_update_repatterning",
    {
      title: "Save reflection answers",
      description:
        "Save nullable answers, current step, or desired action on a draft. answers holds one entry per step in the session's steps list (five for AWARE, eight for IFS, six for legacy_six reflections saved earlier); current_step runs from 1 to that count. In an IFS reflection, part_id records the part the person met and marks the disturbance as a trailhead to it; the reply carries notes for the current step.",
      inputSchema: { id, patch: z.record(z.string(), z.unknown()) },
      annotations: write,
    },
    (a) => run(() => guided(service.updateSession(a.id, a.patch), false)),
  );
  server.registerTool(
    "freedom_get_repatterning",
    {
      title: "Resume a reflection",
      description:
        "Retrieve a reflection for exact resumption, with its framework and the prompt for each step. An open IFS reflection comes with its guide.",
      inputSchema: { id },
      annotations: read,
    },
    (a) =>
      run(() => {
        const session = service.getSession(a.id);
        return session.status === "draft" ? guided(session, true) : session;
      }),
  );
  server.registerTool(
    "freedom_complete_repatterning",
    {
      title: "Complete a reflection",
      description: "Explicitly complete a draft; unanswered steps remain null.",
      inputSchema: { id, confirmed: z.literal(true), idempotency_key: key },
      annotations: write,
    },
    (a) =>
      run(() =>
        service.finishSession(
          a.id,
          "completed",
          a.confirmed,
          a.idempotency_key,
        ),
      ),
  );
  server.registerTool(
    "freedom_abandon_repatterning",
    {
      title: "Set a reflection aside",
      description: "Abandon a draft while retaining its answers.",
      inputSchema: { id, idempotency_key: key },
      annotations: write,
    },
    (a) =>
      run(() =>
        service.finishSession(a.id, "abandoned", false, a.idempotency_key),
      ),
  );
  server.registerTool(
    "freedom_delete_repatterning",
    {
      title: "Delete a reflection",
      description:
        "Delete a reflection and apply documented disturbance state rules.",
      inputSchema: { id },
      annotations: destructive,
    },
    (a) => run(() => service.deleteSession(a.id)),
  );
  server.registerTool(
    "freedom_list_repatterning_sessions",
    {
      title: "Browse reflections",
      description: "List reflection history newest first.",
      inputSchema: {
        ...page,
        disturbance_id: id.optional(),
        status: z.enum(["draft", "completed", "abandoned"]).optional(),
      },
      annotations: read,
    },
    (a) =>
      run(() =>
        service.listSessions(a.disturbance_id, a.status, a.limit, a.cursor),
      ),
  );
  server.registerTool(
    "freedom_add_attachment",
    {
      title: "Attach a link or file",
      description: hosted
        ? "Attach an HTTP(S) link or base64 file. The entire request must fit 256 KiB. Hosted exports include metadata only. Keep your original file because this connector cannot download its bytes."
        : "Attach an HTTP(S) link or an application-managed base64 file (maximum 5 MB). Provide exactly one kind.",
      inputSchema: {
        disturbance_id: id,
        label: z.string().min(1),
        url: z.string().url().optional(),
        content_base64: z.string().optional(),
        filename: z.string().min(1).optional(),
        media_type: z.string().min(1).optional(),
      },
      annotations: write,
    },
    (a) =>
      run(() => {
        if (a.url && !a.content_base64)
          return service.addLinkAttachment(a.disturbance_id, a.label, a.url);
        if (a.content_base64 && a.filename && a.media_type && !a.url)
          return service.addManagedAttachment(
            a.disturbance_id,
            a.label,
            a.filename,
            a.media_type,
            a.content_base64,
          );
        throw new DomainError(
          "VALIDATION_ERROR",
          "Provide a URL or file content with filename and media_type, not both",
        );
      }),
  );
  server.registerTool(
    "freedom_delete_attachment",
    {
      title: "Delete an attachment",
      description:
        "Delete attachment metadata and any application-managed file.",
      inputSchema: { id },
      annotations: destructive,
    },
    (a) => run(() => service.deleteAttachment(a.id)),
  );
  server.registerTool(
    "freedom_export_data",
    {
      title: "Export the journal",
      description: hosted
        ? "Return your records and attachment metadata inline as JSON or CSV. File contents are excluded."
        : "Export all local user records as JSON or a CSV directory bundle.",
      inputSchema: { format: z.enum(["json", "csv"]) },
      annotations: read,
    },
    (a) =>
      run(() =>
        hosted ? service.exportRecords(a.format) : service.exportData(a.format),
      ),
  );
  server.registerTool(
    "freedom_delete_all_data",
    {
      title: "Delete everything",
      description:
        "Permanently delete all application-managed user data after exact confirmation.",
      inputSchema: { confirmation: z.literal("DELETE_ALL_USER_DATA") },
      annotations: destructive,
    },
    (a) => run(() => service.deleteAllData(a.confirmation)),
  );
  server.registerResource(
    "freedom-dashboard",
    pageUri,
    { title: "Freedom dashboard", mimeType: pageType },
    async () => ({
      contents: [
        {
          uri: pageUri,
          mimeType: pageType,
          text: await pageHtml(),
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    }),
  );
  server.registerTool(
    "freedom_show_dashboard",
    {
      title: "Show the dashboard",
      description: dashboardDescription,
      annotations: read,
      _meta: { ui: { resourceUri: pageUri } },
    },
    () => {
      try {
        const checklist = service.checklist();
        return {
          content: [{ type: "text" as const, text: summary(checklist) }],
          structuredContent: dashboard(checklist),
        };
      } catch (error) {
        return { ...failure(error), isError: true };
      }
    },
  );
  server.registerTool(
    "freedom_show_history",
    {
      title: "Show the history",
      description: historyDescription,
      annotations: read,
      _meta: { ui: { visibility: ["app"] } },
    },
    () => {
      try {
        return {
          content: [{ type: "text" as const, text: historySummary }],
          structuredContent: history(service.completedMoments()),
        };
      } catch (error) {
        return { ...failure(error), isError: true };
      }
    },
  );
  return server;
}

export async function startMcpServer(): Promise<void> {
  await createMcpServer().connect(new StdioServerTransport());
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await startMcpServer();
