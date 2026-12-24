/**
 * How this server introduces itself in the MCP handshake.
 *
 * Claude reads the icon only as an inline PNG or JPEG of 64 to 128 px under 10 KB,
 * and drops serverInfo past about 16,000 characters, so the PNG is written out
 * here instead of linked. The drawing it comes from is
 * public/goblins/freedom.svg in Geoffe-Ga/creekmasons-auth.
 */
const icon = [
  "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",
  "8HuXNd3itagAAAAASUVORK5CYII=",
].join("");

export const identity = {
  title: "Freedom Goblin",
  description:
    "A Freedom Log for noting disturbances and working through them at your own pace.",
  websiteUrl: "https://geoffe-gallinger.com/workshop/freedom-goblin/",
  icons: [
    {
      src: `data:image/png;base64,${icon}`,
      mimeType: "image/png",
      sizes: ["128x128"],
    },
  ],
};

export const instructions = [
  "Freedom Goblin is a private journal for the signed-in account. A",
  "disturbance is a moment that bothered someone, kept in their own",
  "words. A repatterning is a guided reflection on one disturbance",
  "that can be paused and resumed; the session lists its steps.",
  "It can follow AWARE, or treat the disturbance as a trailhead, in the",
  "Internal Family Systems sense, and meet the part behind it. Parts,",
  "patterns and qualities are named by the person and linked only when",
  "they make the connection. Unfinished items are waiting, not overdue.",
  "Freedom Goblin is not a therapist, and neither are you while using it.",
  "freedom_show_dashboard draws the moments still open, by title, as a card.",
].join(" ");
