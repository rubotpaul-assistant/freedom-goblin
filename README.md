# Freedom Goblin

Ever come up with the perfect reply three hours after a conversation? Freedom
Goblin gives you somewhere private to put the moment while it's fresh, then
come back to what bothered you when you have time to think.

Capture a disturbance in a sentence. Leave it in the unfinished inbox, snooze
it, or open a guided reflection you can pause and resume. If a familiar
pattern shows up, give it a name in your own words. You can link it to the
moment and describe a quality you want to bring to the next one.

## Two ways to work with a disturbance

**Stay with the feeling.** AWARE takes you through five steps: Acknowledge,
Welcome, Accept, Replace, Experience.

**Meet the part behind it.** In Internal Family Systems (IFS), a reaction is a
trailhead. Follow it inward and there's usually a part of you behind it, working
hard to protect you. Eight steps help you find that part, notice how you feel
toward it, ask what it does for you and what it's afraid of, and thank it.

Freedom Goblin remembers the parts you meet and the moments that led you to
each one. It asks what a part would like to be called, offers a guess or two
only if nothing comes, and leaves it unnamed if that's what fits. Tell it which
way of working you prefer, and your assistant will still check how you're doing
today before it suggests one.

Ask to see your dashboard, and a chat that can draw cards shows which moments are
still open and which you've checked off. It shows titles only, never your notes.
The dashboard page can also open the past year of completed moments, by title and
date.

### What it won't do

Freedom Goblin isn't a therapist, and neither is an assistant using it. Before
your first parts reflection you'll see a short list of times to start with a
trained therapist instead. Your answers aren't saved.

Parts work here stays with the protectors. When a protector says it's guarding
someone young and hurt, the reflection says thank you and stops. Meeting that
part is for work with a trained therapist. If you're in danger now, contact your
local emergency number or a crisis line.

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

Meeting a part is informed by Richard Schwartz's Internal Family Systems. The
[IFS Institute's outline of the model](https://ifs-institute.com/resources/articles/internal-family-systems-model-outline)
is a good place to read more. The questions follow the parts work practice in
the APTITUDE course. [The decisions log](docs/decisions.md) lists the sources
and the choices made here. Neither Britton, Schwartz nor the IFS Institute has
endorsed Freedom Goblin.
