/**
 * The Freedom dashboard: a checklist of moments, by title, drawn as a card.
 *
 * Titles are the only words of the person's that may leave here. The input type
 * holds nothing else, so a note cannot slip in by mistake.
 *
 * goblin-dashboard.html is an exact copy of the page built in
 * workshop-dashboard/ in Geoffe-Ga/geoffe-gallinger. Change it there, then copy
 * it here.
 */
import { readFile } from "node:fs/promises";

export const pageUri = "ui://freedom-goblin/dashboard.html";
export const pageType = "text/html;profile=mcp-app";
export const link =
  "https://geoffe-gallinger.com/workshop/freedom-goblin/dashboard/";
export const description = [
  "Show the Freedom dashboard: a checklist of moments still open, by title, and",
  "a closed archive of the ones checked off. Call this only when the person asks",
  "to see, open, check on or link it, or asks what's waiting in their log. Never",
  "offer it yourself, and never call it in the middle of a reflection. It shows",
  "titles only. Don't read the titles out or comment on them unless asked.",
  "Nothing on it is overdue. If the chat can't draw the card, give the one-line",
  "summary and the link from the result. When the card shows, don't repeat it in",
  "words.",
].join(" ");

/** How many titles each half of the checklist holds. */
export const mostTitles = 20;
const longestTitle = 80;

/** What the dashboard may know of the journal: counts and titles. */
export interface Checklist {
  noted: number;
  under_way: number;
  checked_off: number;
  /** Titles of open moments, newest first. */
  open: Array<string | null>;
  /** Titles of moments that are checked off, newest first. */
  done: Array<string | null>;
}

/** Read the bundled page, which sits beside src/ here and lib/ in the image. */
export function pageHtml(): Promise<string> {
  return readFile(
    new URL("../dashboard/goblin-dashboard.html", import.meta.url),
    "utf8",
  );
}

/** Make a title fit one row, cutting a long one at a word. */
export function shorten(title: string | null): string {
  const whole = (title ?? "").replace(/\s+/g, " ").trim();
  if (!whole) return "Untitled moment";
  const letters = [...whole];
  if (letters.length <= longestTitle) return whole;
  const start = letters.slice(0, longestTitle).join("");
  const words = start.slice(0, Math.max(0, start.lastIndexOf(" ")));
  return `${words || letters.slice(0, longestTitle - 1).join("")}…`;
}

const rows = (titles: Array<string | null>) =>
  titles.slice(0, mostTitles).map((title) => ({ title: shorten(title) }));
const display = (count: number) => count.toLocaleString("en-US");

/** Work out what the page draws. */
export function dashboard(checklist: Checklist) {
  const { noted, under_way, checked_off } = checklist;
  const waiting = noted + under_way;
  const shared = {
    version: 1,
    goblin: "freedom",
    line:
      waiting === 0
        ? "Nothing waiting"
        : waiting === 1
          ? "No hurry on this one"
          : "No hurry on any of them",
    action: waiting
      ? { label: "Open one", say: "I'd like to open something from my log." }
      : {
          label: "Note a moment",
          say: "I'd like to note a moment in my log.",
        },
    link,
  };
  if (waiting + checked_off === 0)
    return { ...shared, empty: true, main: null, bubbles: [] };
  return {
    ...shared,
    empty: false,
    main: { value: display(waiting), label: "waiting" },
    bubbles: [
      { glyph: "mail", value: display(noted), label: "noted" },
      { glyph: "half", value: display(under_way), label: "under way" },
      { glyph: "bird", value: display(checked_off), label: "checked off" },
    ],
    list: {
      open: rows(checklist.open),
      open_total: waiting,
      done: rows(checklist.done),
      done_total: checked_off,
    },
  };
}

/** Say the counts in one line, without any titles. */
export function summary({ noted, under_way, checked_off }: Checklist): string {
  const waiting = noted + under_way;
  const counts =
    waiting + checked_off === 0
      ? "Nothing waiting."
      : `${display(waiting)} waiting, ${display(checked_off)} checked off.`;
  return `${counts} Dashboard: ${link}`;
}
