# WhatsApp Agent

> ⚠️ **Personal, non-open-source project — All Rights Reserved.**
> The source is published publicly for reference/demonstration only. It is **not**
> open source. No license to use, copy, modify, or distribute is granted.
> See [LICENSE](./LICENSE).

A WhatsApp Web automation agent that injects into WhatsApp Web's internal API
(via [@wppconnect/wa-js](https://github.com/wppconnect-team/wa-js)) to receive,
store, and send messages — driven by an AI agent instead of fragile DOM scraping.

This repository contains two implementations:

## `mcp-version/` — MCP Server

Exposes WhatsApp as an **MCP (Model Context Protocol)** server so Claude Code and
other AI agents can operate WhatsApp as a native tool.

- **Browser automation:** Playwright (persistent Chromium context)
- **WhatsApp API:** `@wppconnect/wa-js` injected into WhatsApp Web
- **Storage:** SQLite (`better-sqlite3`)
- **Interface:** MCP server (`@modelcontextprotocol/sdk`)
- **Tools:** `send_message`, `list_chats`, `get_history`, `get_stats`,
  `get_new_messages`, `logout`

```bash
cd mcp-version
npm install
npm run login   # scan QR once; session is persisted
npm run start   # start MCP server
```

## `pi-version/` — Desktop App (Electron)

A standalone Electron desktop app with a chat UI, built on the Pi agent runtime
(`@earendil-works/pi-agent-core`).

- **Shell:** Electron + Vite + React
- **Agent runtime:** `@earendil-works/pi-ai` / `pi-agent-core`
- **WhatsApp API:** `@wppconnect/wa-js`
- **Storage:** SQLite (`better-sqlite3`)

```bash
cd pi-version
npm install
npm run dev       # run in development
npm run package   # build a distributable (electron-builder)
```

## Notes

- Requires a logged-in WhatsApp session (QR scan on first run).
- Session credentials (`.wa-session/`), local databases (`*.db`), and `.env`
  are **git-ignored** and never committed.
- This automates WhatsApp Web; use it in accordance with WhatsApp's Terms of
  Service and at your own risk.

## License

Copyright (c) 2026 Kenneth Kwok. **All Rights Reserved.** Non-open-source.
See [LICENSE](./LICENSE).
