# WhatsApp Bot - Module Overview & Roadmap

## 1. Project Overview

WhatsApp Bot is a WhatsApp Web automation tool built with Playwright and WPPConnect/wa-js. It injects into WhatsApp Web's internal API to receive, store, and send messages — bypassing fragile DOM selectors for maximum stability.

The bot exposes its capabilities as an MCP (Model Context Protocol) Server, enabling Claude Code and other AI agents to directly operate WhatsApp as a native tool.

### Core Capabilities

- Real-time message monitoring across all chats
- Message sending by contact name (fuzzy search)
- Conversation history retrieval and local caching
- Message statistics and analytics
- Persistent login (QR scan once, session reused)

### Tech Stack

| Component | Technology |
|-----------|-----------|
| Browser Automation | Playwright (persistent Chromium context) |
| WhatsApp API | @wppconnect/wa-js (injected into WhatsApp Web) |
| Data Storage | SQLite via better-sqlite3 |
| Agent Interface | MCP Server (@modelcontextprotocol/sdk) |
| Language | TypeScript (Node.js, ESM) |

## 2. Architecture

```
                         ┌─────────────────────┐
                         │    Claude Code /     │
                         │    Other Agents      │
                         └────────┬─────────────┘
                                  │ MCP Protocol (stdio)
                         ┌────────▼─────────────┐
                         │      mcp.ts          │
                         │  6 MCP Tools:        │
                         │  - send_message      │
                         │  - list_chats        │
                         │  - get_history       │
                         │  - get_stats         │
                         │  - get_new_messages  │
                         │  - logout            │
                         └────────┬─────────────┘
                                  │
              ┌───────────────────┼───────────────────┐
              │                   │                   │
     ┌────────▼──────┐  ┌────────▼──────┐  ┌─────────▼─────┐
     │  whatsapp.ts  │  │  database.ts  │  │  browser.ts   │
     │  wa-js inject │  │  SQLite CRUD  │  │  Playwright   │
     │  msg listen   │  │  msg storage  │  │  persistent   │
     │  send/receive │  │  stats query  │  │  context      │
     └───────────────┘  └───────────────┘  └───────────────┘
              │
     ┌────────▼──────────────┐
     │   WhatsApp Web        │
     │   (web.whatsapp.com)  │
     └───────────────────────┘
```

### Module Responsibilities

| Module | File | Responsibility |
|--------|------|---------------|
| Types | `src/types.ts` | Message, ChatInfo, ContactMatch, MessageStats |
| Browser | `src/browser.ts` | Launch Chromium, persistent session, CSP bypass |
| WhatsApp | `src/whatsapp.ts` | wa-js injection, message listener, send/receive, contact search |
| Database | `src/database.ts` | SQLite storage, dedup by wa_msg_id, stats aggregation |
| MCP Server | `src/mcp.ts` | Wrap WhatsApp functions as MCP tools |
| Entry Point | `src/index.ts` | Orchestrate startup, connect MCP transport |
| Login | `src/login.ts` | Standalone QR code scanning |
| CLI | `src/cli.ts` + `src/cli-entry.ts` | Manual debugging interface |

## 3. Usage

### Quick Start

```bash
# Install dependencies
npm install

# Install Playwright browser
npx playwright install chromium

# Build
npm run build

# First-time login (scan QR code)
npm run login

# Start MCP Server (for agents)
npm run start:mcp

# Or start CLI mode (for debugging)
npm run start:cli
```

### Register with Claude Code

```bash
claude mcp add whatsapp -- node /path/to/whatsapp_bot/dist/index.js
```

After registration, agents can use WhatsApp tools directly:

```
> Use whatsapp to list my chats
> Use whatsapp to send "Meeting at 3pm" to Alice
> Use whatsapp to get my message stats
```

## 4. Future Roadmap

### Phase 1: Message Summarization & Forwarding (Next)

**Goal**: Automatically summarize incoming messages and forward summaries to designated recipients on a whitelist.

**Use Cases**:

1. **Executive Summary** — A manager receives hundreds of messages across multiple groups daily. The bot summarizes key discussions from each group and sends a daily/hourly digest to the manager.

2. **Team Relay** — Messages from external clients are summarized and forwarded to the relevant internal team members, filtering noise and highlighting action items.

3. **Monitoring Alert** — Monitor specific groups for keywords or topics. When detected, generate a summary and push it to a designated contact immediately.

**Feature Requirements**:

| Feature | Description |
|---------|------------|
| Whitelist Config | JSON config defining who receives summaries and from which chats |
| Summarization | Call Claude API to summarize batched messages |
| Scheduled Digest | Periodic summarization (e.g., every hour, every day at 9am) |
| Immediate Trigger | Keyword/mention-based instant forwarding |
| Summary Format | Structured output: key points, action items, mentions |

**Whitelist Configuration Example**:

```json
{
  "rules": [
    {
      "name": "Daily digest for manager",
      "source_chats": ["Engineering Group", "Product Group"],
      "target_contact": "Manager Wang",
      "schedule": "0 9,18 * * *",
      "summary_prompt": "Summarize the key discussions, decisions, and action items.",
      "language": "zh-CN"
    },
    {
      "name": "Client alert for sales",
      "source_chats": ["Client - ABC Corp"],
      "target_contact": "Sales Team Lead",
      "trigger": "immediate",
      "keywords": ["urgent", "complaint", "deadline"],
      "summary_prompt": "Summarize the client's concern and urgency level."
    }
  ]
}
```

**Implementation Path**:

```
Phase 1a: Summarization Core
  ├── Add Anthropic SDK dependency (@anthropic-ai/sdk)
  ├── Create src/summarizer.ts
  │   ├── fetchMessagesSince(chatId, timestamp) — query DB for message batch
  │   ├── summarizeMessages(messages, prompt, language) — call Claude API
  │   └── formatSummary(raw) — structure into key points / action items
  └── Add MCP tool: summarize_chat(contact, since, prompt)

Phase 1b: Whitelist & Forwarding
  ├── Create config/rules.json — whitelist rules definition
  ├── Create src/rules.ts
  │   ├── loadRules() — read and validate config
  │   ├── matchRule(message) — check if message triggers any rule
  │   └── executeRule(rule) — summarize + forward to target
  └── Add MCP tools:
      ├── list_rules() — show active forwarding rules
      ├── add_rule(config) — create new rule
      └── remove_rule(name) — delete a rule

Phase 1c: Scheduling
  ├── Create src/scheduler.ts
  │   ├── startScheduler(rules) — init cron jobs from rules config
  │   ├── runDigest(rule) — execute scheduled summarization
  │   └── runKeywordCheck(rule, message) — check immediate triggers
  ├── Integrate scheduler into index.ts startup flow
  └── Add MCP tools:
      ├── trigger_digest(rule_name) — manually trigger a digest
      └── get_digest_history(rule_name) — view past digests
```

**Data Flow**:

```
New messages arrive
    │
    ├── Always: store in SQLite (existing)
    │
    ├── Keyword trigger?
    │   └── Yes → summarize batch → send to target contact → log
    │
    └── Scheduled digest?
        └── Cron fires → query messages since last digest
            → summarize → send to target contact → log
```

### Phase 2: Intelligent Auto-Reply (Future)

- Rule-based auto-reply with Claude API for natural responses
- Context-aware replies (read conversation history before responding)
- Configurable personality/tone per contact or group
- Reply approval mode (agent drafts reply, human approves before sending)

### Phase 3: Multi-Channel Integration (Future)

- Bridge WhatsApp messages to other platforms (Slack, Telegram, Email)
- Unified inbox across channels
- Cross-platform message forwarding with summarization

### Phase 4: Analytics Dashboard (Future)

- Web-based dashboard for message analytics
- Response time tracking
- Contact activity heatmaps
- Sentiment analysis on conversations

## 5. Limitations & Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| WhatsApp Web updates break wa-js | Bot stops working | Pin wa-js version, monitor releases, update within days |
| Account ban from automation | Loss of WhatsApp account | Only respond to incoming, randomize delays, keep volume low |
| wa-js module finder failures | Partial functionality loss | Graceful degradation, error handling per tool |
| Session expiry | Need to re-scan QR | Persistent context handles most cases, login script for recovery |
| CSP policy changes | Script injection blocked | bypassCSP flag in Playwright handles this |

## 6. Development Notes

### Running Tests

```bash
npm test
```

### Project Structure

```
whatsapp_bot/
├── src/
│   ├── __tests__/          # Unit tests
│   ├── browser.ts          # Playwright browser management
│   ├── cli.ts              # CLI command handlers
│   ├── cli-entry.ts        # CLI mode entry point
│   ├── database.ts         # SQLite operations
│   ├── index.ts            # MCP server entry point
│   ├── login.ts            # QR code login script
│   ├── mcp.ts              # MCP server & tool definitions
│   ├── types.ts            # TypeScript interfaces
│   └── whatsapp.ts         # wa-js injection & WhatsApp API
├── data/                   # SQLite database (runtime)
├── .wa-session/            # Browser session (runtime)
├── .mcp.json               # Claude Code MCP registration
├── docs/                   # Design specs & plans
├── package.json
└── tsconfig.json
```
