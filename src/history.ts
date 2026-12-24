/**
 * The Freedom history: a year of completed moments, by title and date. The
 * dashboard page asks for it when a person opens their history.
 *
 * As on the dashboard, titles are the only words of the person's that may leave
 * here. The input type holds nothing else, so a note cannot slip in by mistake.
 */
import { shorten } from "./dashboard.js";

export const description = [
  "The past year of integrated and closed moments for the dashboard page: titles",
  "and completion dates only. Never offer it, read it out or comment on it.",
].join(" ");
export const summary = "History for the dashboard page.";

/** What the history may know of one completed moment. */
export interface CompletedMoment {
  title: string | null;
  /** The UTC instant it was completed, or null when that is no longer known. */
  at: string | null;
}
export type History = {
  version: 1;
  goblin: "freedom";
  kind: "moments";
  moments: Array<{ title: string; at: string | null }>;
  total: number;
};

const mostMoments = 200;
const yearOfDays = 365 * 86_400_000;

/** The first moment the history covers. */
export const historyStart = (now: string): string =>
  new Date(Date.parse(now) - yearOfDays).toISOString();

/** Lay out completed moments, given newest first. */
export const history = (completed: CompletedMoment[]): History => ({
  version: 1,
  goblin: "freedom",
  kind: "moments",
  moments: completed
    .slice(0, mostMoments)
    .map(({ title, at }) => ({ title: shorten(title), at })),
  total: completed.length,
});
