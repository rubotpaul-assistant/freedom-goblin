/**
 * Reflection frameworks and their step prompts.
 *
 * A reflection follows AWARE (Acknowledge, Welcome, Accept, Replace,
 * Experience), adapted from Scott Britton's "Accept, Release and Replace"
 * practice, or an IFS-informed path that treats the disturbance as a trailhead
 * to a part. Reflections saved before AWARE keep the six earlier questions so
 * their answers stay readable.
 *
 * This module has no runtime dependencies so the browser bundle can share it.
 */
export const reflectionFrameworks = ["aware", "ifs", "legacy_six"] as const;
export type ReflectionFramework = (typeof reflectionFrameworks)[number];
/** Frameworks a new reflection can use. */
export const startableFrameworks = ["aware", "ifs"] as const;
export type StartableFramework = (typeof startableFrameworks)[number];
export const frameworkNames: Record<ReflectionFramework, string> = {
  aware: "AWARE",
  ifs: "IFS",
  legacy_six: "six-question",
};

export interface ReflectionStep {
  name: string;
  prompt: string;
}

/** The framework a new reflection uses unless another is asked for. */
export const currentFramework: StartableFramework = "aware";

type StepTable = Record<ReflectionFramework, readonly ReflectionStep[]>;

export const reflectionSteps: StepTable = {
  aware: [
    {
      name: "Acknowledge",
      prompt:
        "What pattern or feeling is here? Name it, and the emotion beneath the thought if you can.",
    },
    {
      name: "Welcome",
      prompt:
        "Welcome it with open arms. Where do you feel it in your body, and what are the sensations?",
    },
    {
      name: "Accept",
      prompt:
        "Can you accept that you feel this? Stay with it until it is fully felt, and notice whether you can let it go.",
    },
    {
      name: "Replace",
      prompt:
        "What more empowering truth arises in its place? Let it come on its own; whatever comes is enough.",
    },
    {
      name: "Experience",
      prompt:
        "Feel into the new truth. What is it like to experience it in your body now?",
    },
  ],
  ifs: [
    {
      name: "Arrive",
      prompt:
        "Feel your feet and let a few long breaths go. Everyone in here is welcome, and nobody has to go anywhere today. What do you notice as you settle?",
    },
    {
      name: "Find",
      prompt:
        "Treat this moment as a trailhead. When you turn toward it, who shows up, and where are they in or around your body?",
    },
    {
      name: "Meet",
      prompt:
        "Let this part come a little clearer. Does it have a shape, a voice or an age? Have you met it before, and is there something it would like to be called?",
    },
    {
      name: "Feel toward",
      prompt:
        "How do you feel toward this part? If the answer isn't curious or kind, another part is speaking. Ask it for a little room, and if it won't give any, get to know that one instead.",
    },
    {
      name: "Befriend",
      prompt:
        "Ask it, and wait for the answer: What do you do for me? How long have you been doing it?",
    },
    {
      name: "Fears",
      prompt:
        "Ask it: What are you afraid would happen if you stopped? What would you like me to know?",
    },
    {
      name: "Permission",
      prompt:
        "Ask it: Is there someone you're protecting? Would it be all right, someday, if I got to know them, with help? If the answer is no, the answer is no. If it's yes, say thank you and leave it there for today.",
    },
    {
      name: "Close",
      prompt:
        "Thank everyone who showed up, including the ones who objected. Feel your feet again. Who did you meet, and what is one thing they said?",
    },
  ],
  legacy_six: [
    {
      name: "What happened",
      prompt: "What happened, stated as plainly as possible?",
    },
    {
      name: "What was disturbed",
      prompt: "What was disturbed, triggered, resisted, or closed?",
    },
    {
      name: "What I held",
      prompt: "What did I believe, fear, demand, or protect in that moment?",
    },
    {
      name: "Pattern",
      prompt:
        "Does this connect to an existing pattern, or is a new pattern emerging?",
    },
    {
      name: "Quality",
      prompt:
        "What openhearted quality would be available without denying what happened?",
    },
    {
      name: "Embodiment",
      prompt: "What would embody that quality now, if any action is wanted?",
    },
  ],
};

/** The most steps any framework has. */
export const maxReflectionSteps = Math.max(
  ...Object.values(reflectionSteps).map((steps) => steps.length),
);

/** Said at the start of every IFS reflection. */
export const partsWorkNotice =
  "This is a journal with some good questions in it. It isn't therapy, and neither Freedom Goblin nor an assistant using it is a therapist. You can stop at any point. If you feel more flooded than curious, do: open your eyes, feel your feet, and go and find a person.";

/** Shown while the part chosen in an IFS reflection is marked as an exile. */
export const exileCaution =
  "This part is marked as an exile, so leave it be here. Don't question it or go closer. Ask which part looks after it, and get to know that one instead. Meeting this one is for work with a trained therapist.";

/** Read before a first IFS reflection. Answers are never stored. */
export const whenToSeeATherapist = [
  "You've lived through abuse or trauma that still floods you when you get near it.",
  "You're having thoughts of suicide, or you're hurting yourself.",
  "You lose time, go numb or feel unreal under stress, or you live with psychosis.",
  "An eating disorder or an addiction is one of the ways you put out fires.",
  "You're not safe where you're living.",
] as const;

/**
 * Return the steps for a stored framework value.
 *
 * A value this version doesn't know is treated as AWARE.
 */
export function stepsFor(framework: string): readonly ReflectionStep[] {
  return Object.hasOwn(reflectionSteps, framework)
    ? reflectionSteps[framework as ReflectionFramework]
    : reflectionSteps.aware;
}

/** Describe steps as one numbered line, for tool descriptions. */
export function describeSteps(steps: readonly ReflectionStep[]): string {
  return steps.map((s, i) => `${i + 1}. ${s.name}: ${s.prompt}`).join(" ");
}
