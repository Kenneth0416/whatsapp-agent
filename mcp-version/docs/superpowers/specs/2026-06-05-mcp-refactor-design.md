# WhatsApp Bot MCP Refactor Design Spec

## Overview

Refactor the WhatsApp bot from CLI-only mode to an MCP (Model Context Protocol) Server, allowing Claude Code agents to call WhatsApp functions as native tools. The bottom layers (browser.ts, whatsapp.ts, database.ts) remain unchanged — only the top-level entry point and interface layer change.

## Strategy

Add an MCP adapter layer on top of existing modules. No rewrites.

### File Changes

| File | Action |
|------|--------|
| `src/mcp.ts` | **New** — MCP Server, wraps whatsapp.ts methods as MCP tools |
| `src/login.ts` | **New** — Standalone login script for QR code scanning |
| `src/index.ts` | **Modify** — Launch MCP Server instead of CLI |
| `src/cli.ts` | **Keep** — Unchanged, available for manual debugging |
| `src/whatsapp.ts` | **No change** |
| `src/browser.ts` | **No change** |
| `src/database.ts` | **No change** |
| `src/types.ts` | **No change** |
| `package.json` | **Modify** — Add `@modelcontextprotocol/sdk`, add `login` and `start:mcp` scripts |
| `.mcp.json` | **New** — Claude Code MCP registration |

## MCP Tools

### send_message

Send a WhatsApp message to a contact by name (fuzzy search).

- **Parameters**: `contact: string` (required), `message: string` (required)
- **Returns**: `{status: "ok", messageId: string, to: string}`
- **Errors**: Contact not found, send failure

### list_chats

List recent WhatsApp chats.

- **Parameters**: `limit?: number` (default 30)
- **Returns**: `{chats: Array<{chat_id, name, is_group, unread_count}>}`

### get_history

Get conversation history with a contact.

- **Parameters**: `contact: string` (required), `limit?: number` (default 20)
- **Returns**: `{contact: string, messages: Array<{sender_name, content, direction, timestamp}>}`
- **Behavior**: Reads from local DB first; if empty, fetches from WhatsApp via wa-js and backfills DB

### get_stats

Get message statistics.

- **Parameters**: none
- **Returns**: `{total: number, by_contact: Array<{sender_id, sender_name, count}>}`

### get_new_messages

Get recent messages from the database. Agent polls this to check for new incoming messages.

- **Parameters**: `limit?: number` (default 50)
- **Returns**: `{messages: Array<Message>, count: number}`

### logout

Logout from WhatsApp and clear session.

- **Parameters**: none
- **Returns**: `{status: "ok"}`

## Startup Flow

### MCP Server (normal operation)

1. Launch browser (launchPersistentContext with .wa-session/)
2. Inject wa-js
3. Check authentication — if not authenticated, return error (user must run `npm run login` first)
4. Initialize SQLite database
5. Sync recent messages from top 10 chats
6. Start background message listener (auto-stores to DB)
7. Connect MCP stdio transport
8. Wait for tool calls from agent

### Login Script (one-time setup)

`npm run login` starts a standalone process:

1. Launch browser (headed)
2. Navigate to WhatsApp Web
3. Inject wa-js
4. Wait for QR code scan (up to 120 seconds)
5. Print success message
6. Exit (session persisted in .wa-session/)

## Error Handling

- All tool responses are JSON
- Errors return `isError: true` with descriptive message
- Authentication failure: prompt user to run `npm run login`
- Browser crash: return error on next tool call, suggest restart
- Contact not found: return error with the query that failed

## Configuration

### .mcp.json (project root)

```json
{
  "mcpServers": {
    "whatsapp": {
      "type": "stdio",
      "command": "node",
      "args": ["dist/index.js"]
    }
  }
}
```

### package.json scripts

```json
{
  "scripts": {
    "build": "tsc",
    "login": "tsc && node dist/login.js",
    "start:mcp": "node dist/index.js",
    "start:cli": "node dist/cli-entry.js",
    "test": "tsc && node --test dist/__tests__/**/*.js"
  }
}
```
