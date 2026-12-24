import type { Part } from "./domain.js";

/**
 * Inviting a part's name.
 *
 * The name belongs to the person and the part, so the open question always
 * comes first and "no name yet" is a full answer. Guesses are written by the
 * connected assistant from the person's own words; this module only decides
 * which of them may be offered and how.
 */

export const maxNameGuesses = 3;

/** Words for what a part does in the model, never offered as its name. */
const roleWords = new Set([
  "exile",
  "firefighter",
  "manager",
  "part",
  "protector",
  "self",
]);

export interface NameInvitation {
  part_id: string;
  current_name: string | null;
  say_first: string;
  say_if_nothing_comes: string;
  offers: string[];
  left_out: Array<{ name: string; reason: string }>;
  known_parts: Array<{ id: string; name: string }>;
  guidance: readonly string[];
}

export const namingGuidance = [
  "Say the first line, then wait. Offer guesses only if nothing comes or they ask for some.",
  "Build guesses from their own words about what it does, how it looks or how it sounds. Keep them kind and concrete, and never a diagnosis, an insult or a judgment.",
  "If this could be someone in known_parts, ask whether they have met it before. Let them decide.",
  "Save a name with freedom_update_part only after they choose it. Record guesses they turn down with freedom_decline_part_names so they are not offered again.",
  "Names can change as a part becomes better known, and a part can stay unnamed.",
] as const;

/** Compare names the way a person would: case, "the" and punctuation aside. */
export function sameName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .replace(/^(?:the|my)\s+/, "")
    .replace(/\s+/g, " ");
}

function quoteList(names: string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  return quoted.length < 2
    ? quoted.join("")
    : `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}`;
}

function sortGuesses(part: Part, others: Part[], guesses: string[]) {
  const declined = new Set(part.declined_names.map(sameName));
  const taken = new Set(others.map((other) => sameName(other.name ?? "")));
  const offers: string[] = [];
  const left_out: NameInvitation["left_out"] = [];
  const seen = new Set(["", sameName(part.name ?? "")]);
  for (const guess of guesses.map((name) => name.trim())) {
    const key = sameName(guess);
    const reason = seen.has(key)
      ? "It is empty, repeated or already this part's name."
      : roleWords.has(key)
        ? "It names a role in the model, not this part."
        : declined.has(key)
          ? "They turned it down before."
          : taken.has(key)
            ? "Another part has this name. Ask whether they are the same part."
            : null;
    seen.add(key);
    if (reason) left_out.push({ name: guess, reason });
    else offers.push(guess);
  }
  return { offers, left_out };
}

export interface GuessOptions {
  guesses?: string[] | undefined;
  mayGuess?: boolean;
}

/** Compose the words that invite a name for `part`. Saves nothing. */
export function inviteName(
  part: Part,
  others: Part[],
  { guesses = [], mayGuess = true }: GuessOptions = {},
): NameInvitation {
  const { offers, left_out } = mayGuess
    ? sortGuesses(part, others, guesses)
    : {
        offers: [],
        left_out: guesses.map((name) => ({
          name,
          reason: "They prefer to be asked without guesses.",
        })),
      };
  const unnamed = "It can also stay unnamed for now.";
  return {
    part_id: part.id,
    current_name: part.name,
    say_first: part.name
      ? `You've been calling this part “${part.name}”. Does that still fit, or would it like to be called something else?`
      : "Is there something this part would like to be called? Take your time. It might be a word, an image or a sound.",
    say_if_nothing_comes: offers.length
      ? `Here is a guess or two to try on, and any of them can be wrong: ${quoteList(offers)}. Does the part like one, or want to change it? ${unnamed}`
      : `That's fine. ${unnamed}`,
    offers,
    left_out,
    known_parts: others.flatMap(({ id, name }) => (name ? [{ id, name }] : [])),
    guidance: namingGuidance,
  };
}
