import { z } from "zod";
import {
  maxReflectionSteps,
  type ReflectionFramework,
  type ReflectionStep,
} from "./reflection.js";

export const disturbanceStatuses = [
  "inbox",
  "ready",
  "in_repatterning",
  "integrated",
  "closed",
  "archived",
] as const;
export type DisturbanceStatus = (typeof disturbanceStatuses)[number];
export type EntityStatus = "active" | "archived";
export type SessionStatus = "draft" | "completed" | "abandoned";

export interface Disturbance {
  id: string;
  title: string | null;
  raw_note: string | null;
  occurred_at: string;
  intensity: number | null;
  context_tags: string[];
  status: DisturbanceStatus;
  archived_from: Exclude<DisturbanceStatus, "archived"> | null;
  snoozed_until: string | null;
  what_happened: string | null;
  sensations: string | null;
  emotions: string | null;
  judgments: string | null;
  resistance: string | null;
  desired_outcome: string | null;
  people_context: string | null;
  created_at: string;
  updated_at: string;
}
export interface Pattern {
  id: string;
  name: string;
  description: string | null;
  common_triggers: string | null;
  protective_purpose: string | null;
  notes: string | null;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}
export interface Quality {
  id: string;
  name: string;
  description: string | null;
  embodiment_cues: string | null;
  practices: string | null;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}
export const partRoles = [
  "protector",
  "manager",
  "firefighter",
  "exile",
] as const;
export type PartRole = (typeof partRoles)[number];
/** A part of the person, in their own words. It may not have a name yet. */
export interface Part {
  id: string;
  name: string | null;
  role: PartRole | null;
  description: string | null;
  body_location: string | null;
  looks_like: string | null;
  job: string | null;
  fears: string | null;
  wants_known: string | null;
  notes: string | null;
  /** Guesses at a name that the person has turned down. */
  declined_names: string[];
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}
/** A disturbance that led the person to a part. */
export interface Trailhead {
  disturbance_id: string;
  title: string | null;
  occurred_at: string;
  note: string | null;
}
export interface PartWithTrailheads extends Part {
  trailheads: Trailhead[];
}
export const approachPreferences = ["ask", "aware", "ifs"] as const;
export const namingPreferences = ["offer", "open"] as const;
export const partSenses = ["body", "image", "voice", "words"] as const;
/** How this person likes to work, as they have said themselves. */
export interface Preferences {
  approach: (typeof approachPreferences)[number];
  /** Offer guesses at a part's name, or only ask openly. */
  naming: (typeof namingPreferences)[number];
  /** How parts tend to show up for them. */
  parts_show_up_as: (typeof partSenses)[number] | null;
  /** What helps and what to avoid, in their words. */
  notes: string | null;
  updated_at: string | null;
}
export interface Session {
  id: string;
  disturbance_id: string;
  started_at: string;
  completed_at: string | null;
  framework: ReflectionFramework;
  steps: readonly ReflectionStep[];
  current_step: number;
  answers: Array<string | null>;
  desired_action: string | null;
  /** The part met in an IFS reflection. */
  part_id: string | null;
  /** Words to show or say before the first question, if any. */
  notice: string | null;
  /** Why not to go on with the part chosen here, if there is a reason. */
  caution: string | null;
  status: SessionStatus;
  created_at: string;
  updated_at: string;
}
export interface Attachment {
  id: string;
  disturbance_id: string;
  kind: "link" | "file";
  label: string;
  url: string | null;
  filename: string | null;
  media_type: string | null;
  size: number | null;
  created_at: string;
  updated_at: string;
}
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}
export interface Mutation<T> {
  record: T;
  replayed: boolean;
}

const timestamp = z.string().datetime({ offset: true });
const nullableText = z.string().max(20_000).nullable().optional();
export const disturbanceCreate = z
  .object({
    title: z.string().max(500).nullable().optional(),
    raw_note: nullableText,
    occurred_at: timestamp.optional(),
    intensity: z.number().int().min(0).max(4).nullable().optional(),
    context_tags: z.array(z.string().min(1).max(80)).max(30).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.title?.trim() && !value.raw_note?.trim())
      context.addIssue({
        code: "custom",
        message: "Enter a title or note",
        path: ["raw_note"],
      });
  });
export const disturbancePatch = z
  .object({
    title: z.string().max(500).nullable().optional(),
    raw_note: nullableText,
    occurred_at: timestamp.optional(),
    intensity: z.number().int().min(0).max(4).nullable().optional(),
    context_tags: z.array(z.string().min(1).max(80)).max(30).optional(),
    status: z.enum(disturbanceStatuses).optional(),
    what_happened: nullableText,
    sensations: nullableText,
    emotions: nullableText,
    judgments: nullableText,
    resistance: nullableText,
    desired_outcome: nullableText,
    people_context: nullableText,
  })
  .strict();
export const libraryCreate = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: nullableText,
    common_triggers: nullableText,
    protective_purpose: nullableText,
    notes: nullableText,
    embodiment_cues: nullableText,
    practices: nullableText,
  })
  .strict();
const partContent = {
  name: z.string().trim().min(1).max(200).nullable().optional(),
  role: z.enum(partRoles).nullable().optional(),
  description: nullableText,
  body_location: nullableText,
  looks_like: nullableText,
  job: nullableText,
  fears: nullableText,
  wants_known: nullableText,
  notes: nullableText,
};
export const partCreate = z
  .object(partContent)
  .strict()
  .refine((value) => Object.values(value).some(Boolean), {
    message: "Describe the part in at least one field; a name can wait",
  });
export const partPatch = z
  .object({ ...partContent, status: z.enum(["active", "archived"]).optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Change at least one field",
  });
export const preferencesPatch = z
  .object({
    approach: z.enum(approachPreferences).optional(),
    naming: z.enum(namingPreferences).optional(),
    parts_show_up_as: z.enum(partSenses).nullable().optional(),
    notes: z.string().max(2_000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Change at least one preference",
  });
export const partNames = z.array(z.string().trim().min(1).max(200)).max(20);
export const sessionPatch = z
  .object({
    current_step: z.number().int().min(1).max(maxReflectionSteps).optional(),
    answers: z
      .array(z.string().max(20_000).nullable())
      .min(1)
      .max(maxReflectionSteps)
      .optional(),
    desired_action: nullableText,
    part_id: z.string().uuid().nullable().optional(),
  })
  .strict();
export const pagination = z
  .object({
    limit: z.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  })
  .strict();

export class DomainError extends Error {
  constructor(
    public readonly code:
      | "VALIDATION_ERROR"
      | "NOT_FOUND"
      | "CONFLICT"
      | "NO_MATCH"
      | "UNAUTHORIZED",
    message: string,
    public readonly field: string | null = null,
  ) {
    super(message);
  }
}

/** Parse input, turning the first problem into a message a person can act on. */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new DomainError(
    "VALIDATION_ERROR",
    issue?.message ?? "Check the fields and try again",
    issue?.path.length ? String(issue.path[0]) : null,
  );
}

export function requireOffsetTimestamp(value: string, field: string): string {
  const parsed = timestamp.safeParse(value);
  if (!parsed.success)
    throw new DomainError(
      "VALIDATION_ERROR",
      `${field} must be an offset-bearing ISO 8601 timestamp`,
      field,
    );
  return new Date(value).toISOString();
}
