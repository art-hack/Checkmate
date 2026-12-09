# CheckMate MCP Server (`checkmate-mcp`)

A lightweight Model Context Protocol (MCP) server that connects AI assistants (Antigravity, Claude Desktop, Cursor, Gemini CLI, Windsurf, etc.) directly to your **CheckMate** Cloud workspace — secured by your live Firestore access rules.

## Setup

1. Open CheckMate in your browser and sign in with Google (Cloud Sync mode).
2. Open **Settings → AI & MCP Sync**.
3. Copy the pre-filled MCP configuration JSON (choose **Read-only** if you only want the AI to inspect your tasks).
4. Paste it into your AI client's MCP configuration file.

### Example Config (Published npm package)

```json
{
  "mcpServers": {
    "checkmate": {
      "command": "npx",
      "args": ["-y", "checkmate-mcp"],
      "env": {
        "CHECKMATE_FIREBASE_API_KEY": "<your-firebase-api-key>",
        "CHECKMATE_FIREBASE_PROJECT_ID": "<your-firebase-project-id>",
        "CHECKMATE_REFRESH_TOKEN": "<copied-from-checkmate-settings>",
        "CHECKMATE_READ_ONLY": "false"
      }
    }
  }
}
```

### Local Development / From Repo

```bash
cd mcp-server
npm install
npm run build
```

Then point `"command": "node"` and `"args": ["/absolute/path/to/Checkmate/mcp-server/dist/index.js"]`.

## Available Tools

- **Read:** `get_board`, `list_projects`, `get_project`, `search_tasks`, `get_scratchpad`
- **Write** *(blocked when `CHECKMATE_READ_ONLY=true`)*: `create_project`, `create_checklist`, `create_task`, `bulk_import_tasks`, `update_task`, `complete_task`, `snooze_task`, `move_task`, `delete_task`, `update_notes`
- **Resource:** `checkmate://board` (live Markdown snapshot of Up Next, Snoozed & Waiting, and Global Scratchpad)

## Security Notes

- Every request authenticates as your Firebase Auth user via your personal refresh token, so CheckMate's Firestore security rules strictly isolate your data from every other user.
- Treat `CHECKMATE_REFRESH_TOKEN` like a password and never commit it to source control.
