import type { Disturbance, Preferences } from "./domain.js";
import {
  frameworkNames,
  type ReflectionFramework,
  type StartableFramework,
} from "./reflection.js";

/**
 * Suggesting how to work with a disturbance.
 *
 * What the person says now outweighs what they saved, and being overwhelmed
 * outweighs both. The result is a suggestion with its reason; the person
 * decides, and nothing passed in here is stored.
 */

/** How the person is in this conversation. */
export interface Moment {
  overwhelmed?: boolean | undefined;
  wants?: StartableFramework | undefined;
  notices_a_part?: boolean | undefined;
}

export interface ApproachFacts {
  disturbance: Pick<Disturbance, "intensity">;
  openReflection: { id: string; framework: ReflectionFramework } | null;
  linkedParts: Array<{ id: string; name: string | null }>;
  preferences: Preferences;
}

export interface Approach {
  suggestion: StartableFramework | "resume" | "ask" | "pause";
  because: string;
  caution: string | null;
}

const topIntensity = 4;

export const approachOptions: ReadonlyArray<{
  framework: StartableFramework;
  name: string;
  what: string;
}> = [
  {
    framework: "aware",
    name: frameworkNames.aware,
    what: "Stay with the feeling itself: name it, welcome it, accept it, and let a truer thought come in its place.",
  },
  {
    framework: "ifs",
    name: frameworkNames.ifs,
    what: "Follow the feeling to the part of you behind it, get to know that part, and ask what it's afraid of.",
  },
];

const smaller =
  "This is at the top of the scale, and meeting a part goes better with something milder.";

type Rule = (facts: ApproachFacts, moment: Moment) => Approach | null;

const suggest = (
  suggestion: Approach["suggestion"],
  because: string,
  caution: string | null = null,
): Approach => ({ suggestion, because, caution });

const overwhelmed: Rule = (_, moment) =>
  moment.overwhelmed
    ? suggest(
        "pause",
        "They're overwhelmed right now. Help them settle first: feet on the floor, a look around the room, someone to be with. The disturbance will keep.",
      )
    : null;

const askedFor: Rule = ({ disturbance, openReflection }, { wants }) => {
  if (!wants || openReflection?.framework === wants) return null;
  const caution =
    wants === "ifs" && disturbance.intensity === topIntensity
      ? `${smaller} Offer that once, then go with their choice.`
      : null;
  return suggest(
    wants,
    openReflection
      ? `They asked for it. There is an open ${frameworkNames[openReflection.framework]} reflection here, so set that aside first; its answers are kept.`
      : "They asked for it, and that outweighs a saved preference.",
    caution,
  );
};

const alreadyOpen: Rule = ({ openReflection }) =>
  openReflection
    ? suggest(
        "resume",
        `There is already an open ${frameworkNames[openReflection.framework]} reflection here.`,
      )
    : null;

const strongMoment: Rule = (facts, moment) =>
  facts.disturbance.intensity === topIntensity &&
  (facts.preferences.approach === "ifs" || partSignal(facts, moment))
    ? suggest(
        "ask",
        `${smaller} Ask whether they'd rather start with a smaller moment, use AWARE, or leave this one for now.`,
      )
    : null;

const preferred: Rule = ({ preferences: { approach } }) =>
  approach === "ask"
    ? null
    : suggest(approach, "It's the approach they said they prefer.");

const partShowing: Rule = (facts, moment) => {
  const because = partSignal(facts, moment);
  return because ? suggest("ifs", because) : null;
};

/** Why this looks like a moment to meet a part, or null. */
function partSignal(
  { linkedParts }: ApproachFacts,
  moment: Moment,
): string | null {
  if (moment.notices_a_part)
    return "They're already speaking of a part of themselves.";
  return linkedParts.length
    ? "This disturbance is already a trailhead to a part they know."
    : null;
}

const rules: readonly Rule[] = [
  overwhelmed,
  askedFor,
  alreadyOpen,
  strongMoment,
  preferred,
  partShowing,
];

export function suggestApproach(
  facts: ApproachFacts,
  moment: Moment = {},
): Approach {
  for (const rule of rules) {
    const approach = rule(facts, moment);
    if (approach) return approach;
  }
  return suggest(
    "ask",
    "Nothing points either way. Offer both in a sentence each and let them pick.",
  );
}
