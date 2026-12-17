# Freedom Goblin

Ever come up with the perfect reply three hours after a conversation? Freedom
Goblin gives you somewhere private to put the moment while it's fresh, then
come back to what bothered you when you have time to think.

Capture a disturbance in a sentence. Leave it in the unfinished inbox, snooze
it, or open a guided reflection you can pause and resume. If a familiar
pattern shows up, give it a name in your own words. You can link it to the
moment and describe a quality you want to bring to the next one.

## Open your local journal

From the repository root with Node.js and npm installed:

```sh
npm ci
npm run server
```

Leave the API running. In a second terminal at the repository root, run
`npm run dev` and open the local address Vite prints. The browser and the
Model Context Protocol (MCP) adapter use the same journal. Configure your MCP client to launch
`npm run --silent mcp` from the repository root. The
[MCP guide](docs/mcp.md) gives the tool arguments and examples.

Set `FREEDOM_DATA_DIR` to choose where local records, attachments, and exports
live. The local app relies on filesystem permissions to protect private
writing. Full deletion clears the active journal. Manage exported files and
external backups separately.

## Try it with your assistant

Add `https://geoffe-gallinger.com/workshop/freedom-goblin/mcp` as a remote MCP connector, then sign in through Creekmasons. Try it with a sample reflection. The Workshop keeps a separate journal for your account on Railway. Your local journal stays on your machine.

Keep original files when attaching them to a Workshop entry. You can export attachment metadata and links, but the connector has no file-download tool. Local exports include copies of the files. [Hosted attachment policy](https://github.com/rubotpaul-assistant/freedom-goblin/issues/7)

## Origin

The reflection practice draws on Scott Britton's Freedom Log and Re-Patterning
work. [Read Britton's introduction to the Freedom Log](https://blog.scottbritton.me/p/the-freedom-log-the-simple-most-transformative).
Each reflection walks through AWARE (Acknowledge, Welcome, Accept, Replace,
Experience), adapted from the "Accept, Release and Replace" method in
[Britton's article on releasing patterns](https://scottbritton.me/writing/how-to-release-and-transform-the-patterns-that-shape-your-reality/).
