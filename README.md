# Freedom Goblin

A local-first reflection application and MCP server inspired by Scott Britton's Freedom Log and Re-Patterning practice. It captures disturbances, keeps an unfinished inbox, supports a resumable optional six-step reflection, and lets the user author patterns and openhearted qualities. It does not interpret private writing or provide therapy, diagnosis, or emergency support.

## Setup and run

Requires the current Node.js LTS and npm.

```bash
npm ci
npm run server   # loopback API on http://127.0.0.1:4317
npm run dev      # in another shell; UI on http://127.0.0.1:5173
```

`FREEDOM_DATA_DIR` selects the application-data directory; the default is `~/.local/share/freedom-goblin`. SQLite, imported attachments, and exports live there. The database is not application-level encrypted; OS file permissions are the at-rest protection. The app makes no external requests.

## MCP

```json
{
  "mcpServers": {
    "freedom": {
      "command": "npm",
      "args": ["run", "mcp"],
      "cwd": "/absolute/path/to/freedom-goblin",
      "env": { "FREEDOM_DATA_DIR": "/absolute/path/to/private/freedom-data" }
    }
  }
}
```

MCP uses stdio and the same service and SQLite database as HTTP. See [docs/mcp.md](docs/mcp.md) for every tool and examples.

## Quality and data control

```bash
./scripts/check-all.sh
npm run build
npm run test:e2e
```

The settings screen and MCP expose JSON/CSV export and confirmed full deletion. Deleting exports or external backups is the user's responsibility. There are no reminders, accounts, analytics, sync, AI calls, or cloud deployment.

Attribution: [Scott Britton, “The Freedom Log — The Simple, Most Transformative Practice For My Consciousness Evolution”](https://blog.scottbritton.me/p/the-freedom-log-the-simple-most-transformative). No endorsement is claimed.
