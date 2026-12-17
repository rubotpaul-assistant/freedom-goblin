/**
 * Reflection frameworks and their step prompts.
 *
 * New reflections follow AWARE (Acknowledge, Welcome, Accept, Replace,
 * Experience), adapted from Scott Britton's "Accept, Release and Replace"
 * practice. Reflections saved before AWARE keep the six earlier questions so
 * their answers stay readable.
 *
 * This module has no runtime dependencies so the browser bundle can share it.
 */
export const reflectionFrameworks = ["aware", "legacy_six"] as const;
export type ReflectionFramework = (typeof reflectionFrameworks)[number];

export interface ReflectionStep {
  name: string;
  prompt: string;
}

/** The framework every new reflection uses. */
export const currentFramework: ReflectionFramework = "aware";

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

/** The most steps any framework has (the six earlier questions). */
export const maxReflectionSteps = reflectionSteps.legacy_six.length;

/**
 * Return the steps for a stored framework value.
 *
 * Only the exact value `legacy_six` maps to the six earlier questions; any
 * other value is treated as AWARE.
 */
export function stepsFor(framework: string): readonly ReflectionStep[] {
  return framework === "legacy_six"
    ? reflectionSteps.legacy_six
    : reflectionSteps.aware;
}

/** Describe steps as one numbered line, for tool descriptions. */
export function describeSteps(steps: readonly ReflectionStep[]): string {
  return steps.map((s, i) => `${i + 1}. ${s.name}: ${s.prompt}`).join(" ");
}
