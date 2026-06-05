# WhatsApp Bot Design Spec

## Overview

A WhatsApp automation tool built with Playwright + WPPConnect/wa-js that can receive, store, and send WhatsApp messages while maintaining login state. Designed for personal assistant use, starting with text messages only.

## Tech Stack

- **Runtime**: Node.js + TypeScript
- **Browser automation**: Playwright (`launchPersistentContext` for session persistence)
- **WhatsApp API**: `@wppconnect/wa-js` (injected via `page.addScriptTag()`)
- **Database**: SQLite via `better-sqlite3`
- **CLI**: Node.js built-in `readline`

## Project Structure

```
whatsapp_bot/
├── src/
│   ├── index.ts              # Entry point: launch browser, inject wa-js, start CLI
│   ├── browser.ts            # Browser management: launch, login, session persistence
│   ├── whatsapp.ts           # WhatsApp operations: inject wa-js, listen, send, get history
│   ├── database.ts           # SQLite operations: store messages, query conversations
│   ├── cli.ts                # CLI interaction: send messages, query stats
│   └── types.ts              # TypeScript type definitions
├── data/
│   └── messages.db           # SQLite database file (generated at runtime)
├── .wa-session/              # Playwright browser session data (generated at runtime)
├── package.json
├── tsconfig.json
└── .gitignore
```

## Core Flow

### Startup

1. Open browser (`launchPersistentContext` with `.wa-session/` directory)
2. Navigate to `web.whatsapp.com`
3. Inject wa-js via `page.addScriptTag()`
4. Wait for `WPP.isReady`
5. Check `WPP.conn.isAuthenticated()`
   - Not logged in: prompt user to scan QR code, wait for auth
   - Logged in: continue
6. Initialize SQLite database
7. Sync recent messages: pull via `WPP.chat.getMessages()`, dedupe against DB by `wa_msg_id`
8. Register message listener: `WPP.on('chat.new_message')`
9. Start CLI interaction loop

### Message Listening

```
WPP.on('chat.new_message') fires
  → Passed to Node.js via page.exposeFunction('onNewMessage')
  → Extract fields: sender_id, sender_name, content, timestamp, chat_id, is_group
  → Insert into SQLite messages table (dedupe by wa_msg_id)
  → Print notification: [New Message] John: Hello
```

### CLI Commands

| Command | Function |
|---------|----------|
| `/send <contact> <message>` | Send message to a contact |
| `/chats` | List all chats |
| `/history <contact> [count]` | View conversation history with someone (from DB) |
| `/stats` | Message statistics: total count, grouped by contact |
| `/help` | Show help |
| `/quit` | Exit program |

### Send Message Flow

```
User types: /send John Hello
  → Find matching contact via WPP.contact
  → If multiple matches: list them for user to choose
  → Call WPP.chat.sendTextMessage(chatId, text)
  → Write sent message to SQLite
  → Print success/failure
```

## Database Design

### messages table

```sql
CREATE TABLE messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id       TEXT NOT NULL,
  sender_id     TEXT NOT NULL,
  sender_name   TEXT,
  content       TEXT NOT NULL,
  direction     TEXT NOT NULL,        -- 'incoming' or 'outgoing'
  is_group      INTEGER DEFAULT 0,
  timestamp     INTEGER NOT NULL,     -- Unix ms
  wa_msg_id     TEXT UNIQUE,          -- WhatsApp message ID for dedup
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE INDEX idx_chat_id ON messages(chat_id);
CREATE INDEX idx_sender_id ON messages(sender_id);
CREATE INDEX idx_timestamp ON messages(timestamp);
```

### Design Decisions

- `wa_msg_id UNIQUE` for dedup — prevents duplicate entries on restart
- `direction` field — distinguishes incoming vs outgoing for stats
- `sender_name` stored redundantly — avoids wa-js calls on every query
- No separate contacts table — not needed now, can be added later
- Timestamps as Integer (Unix ms) — easy to sort and range-query

## Error Handling

### Connection Loss

- Detect via `page` `close`/`crash` events
- Notify user in terminal, attempt to reopen page and re-inject wa-js
- If reconnection fails, prompt user to restart

### Message Listener Resilience

- **Startup sync**: Pull recent messages via `WPP.chat.getMessages()`, compare with DB by `wa_msg_id`, backfill missing ones
- **Non-text messages**: Record as placeholders (`[Image]`, `[Voice]`, `[Video]`), don't discard
- **System messages**: Filter out (group join/leave, name changes, etc.)

### CLI Resilience

- Fuzzy contact matching — if `/send Zhang` matches multiple contacts, list them for selection
- Invalid command format — show usage hint, don't crash

### Out of Scope

- No automatic reconnection loop — manual restart is sufficient for personal use
- No message queue — direct DB writes, no extra complexity
- No encrypted storage — plaintext SQLite, acceptable for personal use
