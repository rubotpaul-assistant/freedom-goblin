# Freedom Goblin

A local-first reflection application and MCP server inspired by Scott Britton's Freedom Log and Re-Patterning practice. It captures disturbances, keeps an unfinished inbox, supports a resumable optional six-step reflection, and lets the user author patterns and openhearted qualities. It does not interpret private writing or provide therapy, diagnosis, or emergency support.

## Setup and run

Requires the current Node.js LTS and npm.

```bash
npm ci
npm run server   # loopback API on http://127.0.0.1:4317
npm run dev      # in another shell; UI on http://127.0.0.1:5173
```

`FREEDOM_DATA_DIR` selects the application-data directory; the default is `~/.local/share/freedom-goblin`. SQLite, imported attachments, and exports live there. The database is not application-level encrypted; OS file permissions are the at-rest protection. The local app stores its data on your machine.

## MCP

```json
{
  "mcpServers": {
    "freedom": {
      "command": "npm",
      "args": ["run", "--silent", "mcp"],
      "cwd": "/absolute/path/to/freedom-goblin",
      "env": { "FREEDOM_DATA_DIR": "/absolute/path/to/private/freedom-data" }
    }
  }
}
```

The local MCP server uses stdio and shares the browser app’s SQLite database when both select the same data directory. See [docs/mcp.md](docs/mcp.md) for every tool and examples.

## Try the Workshop connector

In a remote MCP client, use `https://geoffe-gallinger.com/workshop/freedom-goblin/mcp` and authorize through Creekmasons. Use sample reflections when testing. The connector exposes 33 tools before scope filtering, with 10 read and 23 write operations. Your account grant determines the tools the client sees. The browser editor runs locally, and Workshop data stays in a separate account store on Railway. There is no automatic synchronization.

For file attachments, keep the original file. The hosted connector can store or delete a file, and can export its metadata, but has no file-download tool. Link attachments preserve the URL. Local filesystem exports include copies of managed files. [Hosted attachment policy decision](https://github.com/rubotpaul-assistant/freedom-goblin/issues/7)

## Workshop deployment

Deploy the root Dockerfile in the same Railway environment as `creekmasons-auth`.
Mount a persistent volume at `/data` and run one replica. Set `CLERK_ISSUER`
to the Creekmasons Clerk issuer and `WORKSHOP_SERVICE_KEY` to the product's
matching private authorization credential. The gateway listens on Railway's
`PORT`, checks the product grant for each MCP request, and opens a SQLite store
in the verified account's directory. Hosted exports return record data and attachment metadata inline.

Cloudflare routes the connector at
`https://geoffe-gallinger.com/workshop/freedom-goblin/mcp` and its
OAuth protected-resource metadata to the service. Railway probes `/healthz`.

## Quality and data control

```bash
./scripts/check-all.sh
npm run build
npm run test:e2e
```

The settings screen and MCP expose JSON/CSV export and confirmed full deletion. Deleting exports or external backups is the user's responsibility. Freedom provides explicit capture and reflection tools. It has no reminders, automated interpretation, or analytics.

Attribution: [Scott Britton, “The Freedom Log — The Simple, Most Transformative Practice For My Consciousness Evolution”](https://blog.scottbritton.me/p/the-freedom-log-the-simple-most-transformative). No endorsement is claimed.
