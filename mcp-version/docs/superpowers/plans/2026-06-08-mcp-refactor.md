# WhatsApp Bot MCP Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the WhatsApp bot from CLI-only to an MCP Server so Claude Code agents can call WhatsApp functions as native tools.

**Architecture:** Add an MCP adapter layer (`src/mcp.ts`) on top of existing modules. A new `src/login.ts` handles standalone QR scanning. The entry point (`src/index.ts`) is rewritten to boot the MCP server. Existing modules (browser, whatsapp, database, types) are unchanged.

**Tech Stack:** @modelcontextprotocol/sdk (McpServer + StdioServerTransport), zod, existing Playwright + wa-js + better-sqlite3 stack

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `package.json` | Modify | Add `@modelcontextprotocol/sdk`, `zod` deps; update scripts |
| `tsconfig.json` | Modify | Change moduleResolution to `Node16` for MCP SDK compatibility |
| `src/database.ts` | Modify | Add `getRecentMessages(limit)` method for `get_new_messages` tool |
| `src/mcp.ts` | Create | MCP Server with 6 tools |
| `src/login.ts` | Create | Standalone QR login script |
| `src/index.ts` | Rewrite | Boot browser + wa-js + db + MCP server |
| `.mcp.json` | Create | Claude Code MCP registration |

---

### Task 1: Add MCP SDK Dependencies & Fix Module Resolution

**Files:**
- Modify: `package.json`
- Modify: `tsconfig.json`

- [ ] **Step 1: Install MCP SDK and zod**

Run: `npm install @modelcontextprotocol/sdk zod`
Expected: Packages added to `node_modules/`, `package.json` updated.

- [ ] **Step 2: Update package.json scripts**

Replace the `scripts` section in `package.json`:

```json
{
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "start:mcp": "node dist/index.js",
    "start:cli": "tsc && node dist/cli-entry.js",
    "login": "tsc && node dist/login.js",
    "test": "tsc && node --test dist/__tests__/**/*.js"
  }
}
```

- [ ] **Step 3: Update tsconfig.json for MCP SDK compatibility**

The MCP SDK requires `Node16` module resolution for its subpath exports. Update `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 4: Verify build still passes**

Run: `npx tsc`
Expected: No errors. (If there are errors due to module resolution change, fix any import issues.)

- [ ] **Step 5: Run existing tests**

Run: `npm test`
Expected: All 6 database tests pass.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json
git commit -m "chore: add MCP SDK and zod, update module resolution to Node16"
```

---

### Task 2: Add getRecentMessages to Database

The `get_new_messages` MCP tool needs to query the N most recent messages across all chats. The current `Database` class only has `getMessagesByChat(chatId, limit)` which filters by chat. Add a new method.

**Files:**
- Modify: `src/database.ts`
- Modify: `src/__tests__/database.test.ts`

- [ ] **Step 1: Add test for getRecentMessages**

Add this test to the `describe("Database")` block in `src/__tests__/database.test.ts`:

```typescript
  it("returns recent messages across all chats", () => {
    db.insertMessage(makeMessage({ chat_id: "aaa@c.us", content: "old", timestamp: 100, wa_msg_id: "r1" }));
    db.insertMessage(makeMessage({ chat_id: "bbb@c.us", content: "mid", timestamp: 200, wa_msg_id: "r2" }));
    db.insertMessage(makeMessage({ chat_id: "aaa@c.us", content: "new", timestamp: 300, wa_msg_id: "r3" }));
    const messages = db.getRecentMessages(2);
    assert.strictEqual(messages.length, 2);
    assert.strictEqual(messages[0].content, "mid");
    assert.strictEqual(messages[1].content, "new");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsc && node --test dist/__tests__/database.test.js`
Expected: FAIL — `db.getRecentMessages is not a function`

- [ ] **Step 3: Implement getRecentMessages**

Add to `src/database.ts` — a new prepared statement field and method.

Add the statement field alongside the other `private stmt*` fields:

```typescript
  private stmtGetRecent!: BetterSqlite3.Statement;
```

Initialize it at the end of the constructor, after the other `this.stmt*` assignments:

```typescript
    this.stmtGetRecent = this.db.prepare(`
      SELECT * FROM (
        SELECT * FROM messages
        ORDER BY timestamp DESC
        LIMIT ?
      ) ORDER BY timestamp ASC
    `);
```

Add the method after `getMessagesByChat`:

```typescript
  getRecentMessages(limit: number): Message[] {
    const rows = this.stmtGetRecent.all(limit) as any[];
    return rows.map((r) => ({
      id: r.id,
      chat_id: r.chat_id,
      sender_id: r.sender_id,
      sender_name: r.sender_name,
      content: r.content,
      direction: r.direction,
      is_group: r.is_group === 1,
      timestamp: r.timestamp,
      wa_msg_id: r.wa_msg_id,
    }));
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsc && node --test dist/__tests__/database.test.js`
Expected: All 7 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/database.ts src/__tests__/database.test.ts
git commit -m "feat: add getRecentMessages method for cross-chat queries"
```

---

### Task 3: Create Login Script

**Files:**
- Create: `src/login.ts`

- [ ] **Step 1: Write login script**

Create `src/login.ts`:

```typescript
import { launchBrowser } from "./browser.js";
import { injectWaJs, waitForAuth } from "./whatsapp.js";

async function main(): Promise<void> {
  console.log("WhatsApp Login\n");
  console.log("Launching browser...");

  const { context, page } = await launchBrowser();

  console.log("Injecting wa-js...");
  await injectWaJs(page);

  console.log("Waiting for authentication...");
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );

  if (isAuth) {
    console.log("\nAlready logged in! Session is valid.");
  } else {
    console.log("\nPlease scan the QR code in the browser window...");
    await waitForAuth(page);
    console.log("\nLogin successful! Session saved.");
  }

  console.log("You can now close this window and start the MCP server.");
  console.log("Run: npm run start:mcp\n");

  // Keep browser open briefly so user sees the success message
  await new Promise((resolve) => setTimeout(resolve, 3000));
  await context.close();
}

main().catch((err) => {
  console.error("Login failed:", err.message);
  process.exit(1);
});
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/login.ts
git commit -m "feat: add standalone login script for QR code scanning"
```

---

### Task 4: Create MCP Server

**Files:**
- Create: `src/mcp.ts`

- [ ] **Step 1: Write MCP server module**

Create `src/mcp.ts`:

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Page } from "playwright";
import type { Database } from "./database.js";
import {
  sendMessage,
  listChats,
  findContact,
  getRecentMessages,
  logout,
} from "./whatsapp.js";

export function createMcpServer(page: Page, db: Database): McpServer {
  const server = new McpServer({
    name: "whatsapp",
    version: "1.0.0",
  });

  server.tool(
    "send_message",
    "Send a WhatsApp message to a contact by name",
    {
      contact: z.string().describe("Contact name to search for"),
      message: z.string().describe("Message text to send"),
    },
    async ({ contact, message }) => {
      const matches = await findContact(page, contact);
      if (matches.length === 0) {
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ status: "error", error: `No contact found matching "${contact}"` }) }],
          isError: true,
        };
      }

      const target = matches[0];
      const msg = await sendMessage(page, target.id, message);
      db.insertMessage(msg);

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({
            status: "ok",
            messageId: msg.wa_msg_id,
            to: target.name,
          }),
        }],
      };
    }
  );

  server.tool(
    "list_chats",
    "List recent WhatsApp chats",
    {
      limit: z.number().optional().default(30).describe("Max chats to return"),
    },
    async ({ limit }) => {
      const chats = await listChats(page);
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ chats: chats.slice(0, limit) }),
        }],
      };
    }
  );

  server.tool(
    "get_history",
    "Get conversation history with a contact",
    {
      contact: z.string().describe("Contact name to search for"),
      limit: z.number().optional().default(20).describe("Number of messages to return"),
    },
    async ({ contact, limit }) => {
      const matches = await findContact(page, contact);
      if (matches.length === 0) {
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ status: "error", error: `No contact found matching "${contact}"` }) }],
          isError: true,
        };
      }

      const target = matches[0];
      let messages = db.getMessagesByChat(target.id, limit);

      if (messages.length === 0) {
        messages = await getRecentMessages(page, target.id, limit);
        for (const msg of messages) {
          db.insertMessage(msg);
        }
      }

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({
            contact: target.name,
            messages: messages.map((m) => ({
              sender_name: m.sender_name,
              content: m.content,
              direction: m.direction,
              timestamp: m.timestamp,
            })),
          }),
        }],
      };
    }
  );

  server.tool(
    "get_stats",
    "Get message statistics",
    {},
    async () => {
      const stats = db.getStats();
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify(stats),
        }],
      };
    }
  );

  server.tool(
    "get_new_messages",
    "Get recent messages from the database. Use this to check for new incoming messages.",
    {
      limit: z.number().optional().default(50).describe("Number of recent messages to return"),
    },
    async ({ limit }) => {
      const messages = db.getRecentMessages(limit);
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ messages, count: messages.length }),
        }],
      };
    }
  );

  server.tool(
    "logout",
    "Logout from WhatsApp and clear the session",
    {},
    async () => {
      await logout(page);
      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ status: "ok" }),
        }],
      };
    }
  );

  return server;
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/mcp.ts
git commit -m "feat: add MCP server with 6 WhatsApp tools"
```

---

### Task 5: Rewrite Entry Point for MCP

**Files:**
- Modify: `src/index.ts`

- [ ] **Step 1: Rewrite index.ts**

Replace the entire content of `src/index.ts`:

```typescript
import type { Page } from "playwright";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { launchBrowser, onPageCrash } from "./browser.js";
import { injectWaJs, waitForAuth, startMessageListener, listChats, getRecentMessages } from "./whatsapp.js";
import { Database } from "./database.js";
import { createMcpServer } from "./mcp.js";

async function syncRecentMessages(page: Page, db: Database): Promise<void> {
  const chats = await listChats(page);
  let synced = 0;

  for (const chat of chats.slice(0, 10)) {
    const messages = await getRecentMessages(page, chat.chat_id, 50);
    for (const msg of messages) {
      if (!db.hasMessage(msg.wa_msg_id)) {
        db.insertMessage(msg);
        synced++;
      }
    }
  }

  if (synced > 0) {
    process.stderr.write(`Synced ${synced} messages\n`);
  }
}

async function main(): Promise<void> {
  // All status output goes to stderr (stdout is reserved for MCP protocol)
  process.stderr.write("Starting WhatsApp MCP Server...\n");

  // 1. Launch browser
  const { page } = await launchBrowser();

  // 2. Inject wa-js
  await injectWaJs(page);

  // 3. Check authentication
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );
  if (!isAuth) {
    process.stderr.write("ERROR: Not authenticated. Run 'npm run login' first.\n");
    process.exit(1);
  }
  process.stderr.write("Authenticated.\n");

  // 4. Initialize database
  const db = new Database("data/messages.db");

  // 5. Sync recent messages
  await syncRecentMessages(page, db);

  // 6. Start background message listener
  await startMessageListener(page, (msg) => {
    db.insertMessage(msg);
  });

  // 7. Handle page crash
  onPageCrash(page, () => {
    process.stderr.write("Browser crashed. Exiting.\n");
    db.close();
    process.exit(1);
  });

  // 8. Start MCP server on stdio
  const server = createMcpServer(page, db);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.stderr.write("MCP Server ready.\n");
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`);
  process.exit(1);
});
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/index.ts
git commit -m "feat: rewrite entry point to launch MCP server"
```

---

### Task 6: Create MCP Configuration & CLI Entry Point

**Files:**
- Create: `.mcp.json`
- Create: `src/cli-entry.ts`

- [ ] **Step 1: Create .mcp.json**

Create `.mcp.json` in the project root:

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

- [ ] **Step 2: Create CLI entry point**

The original CLI is preserved for manual debugging. Create `src/cli-entry.ts`:

```typescript
import type { Page } from "playwright";
import { launchBrowser, onPageCrash } from "./browser.js";
import { injectWaJs, waitForAuth, startMessageListener, listChats, getRecentMessages } from "./whatsapp.js";
import { Database } from "./database.js";
import { startCli } from "./cli.js";

async function syncRecentMessages(page: Page, db: Database): Promise<void> {
  console.log("Syncing recent messages...");
  const chats = await listChats(page);
  let synced = 0;

  for (const chat of chats.slice(0, 10)) {
    const messages = await getRecentMessages(page, chat.chat_id, 50);
    for (const msg of messages) {
      if (!db.hasMessage(msg.wa_msg_id)) {
        db.insertMessage(msg);
        synced++;
      }
    }
  }

  console.log(`Synced ${synced} new messages from recent chats.`);
}

async function main(): Promise<void> {
  console.log("Starting WhatsApp Bot (CLI mode)...\n");

  console.log("Launching browser...");
  const { page } = await launchBrowser();

  console.log("Injecting wa-js...");
  await injectWaJs(page);

  const authed = await waitForAuth(page);
  if (!authed) {
    console.error("Authentication failed. Exiting.");
    process.exit(1);
  }
  console.log("Authenticated successfully.\n");

  const db = new Database("data/messages.db");

  await syncRecentMessages(page, db);

  await startMessageListener(page, (msg) => {
    db.insertMessage(msg);
    if (msg.direction === "incoming") {
      const sender = msg.sender_name || msg.sender_id;
      console.log(`\n[New Message] ${sender}: ${msg.content}`);
      process.stdout.write("whatsapp> ");
    }
  });
  console.log("Message listener active.\n");

  onPageCrash(page, () => {
    console.error("\nBrowser page crashed or closed. Please restart the bot.");
    db.close();
    process.exit(1);
  });

  startCli(page, db);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
```

- [ ] **Step 3: Verify everything compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 4: Run tests**

Run: `npm test`
Expected: All 7 tests pass.

- [ ] **Step 5: Commit**

```bash
git add .mcp.json src/cli-entry.ts
git commit -m "feat: add MCP config and CLI entry point for manual debugging"
```

---

### Task 7: Integration Test

- [ ] **Step 1: Build the project**

Run: `npm run build`
Expected: No errors.

- [ ] **Step 2: Test login script**

Run: `npm run login`
Expected:
1. Browser opens with WhatsApp Web
2. If already logged in: "Already logged in! Session is valid."
3. If not: QR code prompt, scan, "Login successful! Session saved."
4. Browser closes after 3 seconds

- [ ] **Step 3: Test MCP server starts**

Run: `node dist/index.js 2>/tmp/mcp-stderr.log &` then check stderr:
```bash
cat /tmp/mcp-stderr.log
```
Expected output includes: "Starting WhatsApp MCP Server...", "Authenticated.", "MCP Server ready."
Then kill the process: `kill %1`

- [ ] **Step 4: Test CLI mode still works**

Run: `npm run start:cli`
Expected: Same behavior as before — browser opens, authenticates, `whatsapp>` prompt appears.
Type `/help` to confirm commands work. Type `/quit` to exit.

- [ ] **Step 5: Register MCP with Claude Code**

Run: `claude mcp add whatsapp -- node dist/index.js`
Then verify: `claude mcp list`
Expected: `whatsapp` appears in the server list.

- [ ] **Step 6: Test MCP tools from Claude Code**

Start a Claude Code session and ask:
- "Use whatsapp to list my chats"
- "Use whatsapp to get message stats"

Expected: Agent calls the MCP tools and returns results.

- [ ] **Step 7: Final commit**

```bash
git add -A
git commit -m "feat: complete MCP refactor — WhatsApp bot as Claude Code tool"
```
