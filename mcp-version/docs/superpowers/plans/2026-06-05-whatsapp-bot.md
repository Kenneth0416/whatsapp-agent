# WhatsApp Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a WhatsApp automation tool that receives, stores, and sends messages via Playwright + wa-js, with a CLI interface and SQLite storage.

**Architecture:** Playwright launches a persistent Chromium instance loading WhatsApp Web. The `@wppconnect/wa-js` library is injected into the page to access WhatsApp's internal APIs for message listening, sending, and history retrieval. Messages are stored in SQLite via `better-sqlite3`. A readline-based CLI provides interactive commands.

**Tech Stack:** TypeScript, Playwright, @wppconnect/wa-js, better-sqlite3, Node.js readline

---

## File Map

| File | Responsibility |
|------|---------------|
| `package.json` | Dependencies and scripts |
| `tsconfig.json` | TypeScript configuration |
| `.gitignore` | Ignore session data, db, node_modules |
| `src/types.ts` | Shared type definitions (Message, ChatInfo, CLI command types) |
| `src/database.ts` | SQLite init, insert, query, stats |
| `src/browser.ts` | Launch persistent browser, navigate, handle page crashes |
| `src/whatsapp.ts` | Inject wa-js, auth check, listen for messages, send, get history, list chats |
| `src/cli.ts` | Readline loop, parse commands, dispatch to whatsapp/database |
| `src/index.ts` | Wire everything together, startup sequence |

---

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.gitignore`

- [ ] **Step 1: Initialize package.json**

```json
{
  "name": "whatsapp-bot",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "dev": "tsc && node dist/index.js"
  },
  "dependencies": {
    "playwright": "^1.52.0",
    "@wppconnect/wa-js": "^4.3.0",
    "better-sqlite3": "^11.0.0"
  },
  "devDependencies": {
    "typescript": "^5.8.0",
    "@types/better-sqlite3": "^7.6.0",
    "@types/node": "^22.0.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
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

- [ ] **Step 3: Create .gitignore**

```
node_modules/
dist/
data/
.wa-session/
```

- [ ] **Step 4: Install dependencies**

Run: `npm install`
Expected: `node_modules/` created, `package-lock.json` generated, no errors.

- [ ] **Step 5: Verify TypeScript compiles**

Run: `mkdir -p src && echo 'console.log("ok");' > src/index.ts && npx tsc`
Expected: `dist/index.ts` created with no errors.

- [ ] **Step 6: Clean up and commit**

```bash
rm src/index.ts dist/index.js
git add package.json package-lock.json tsconfig.json .gitignore
git commit -m "chore: scaffold project with dependencies"
```

---

### Task 2: Type Definitions

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: Write type definitions**

```typescript
export interface Message {
  id?: number;
  chat_id: string;
  sender_id: string;
  sender_name: string | null;
  content: string;
  direction: "incoming" | "outgoing";
  is_group: boolean;
  timestamp: number;
  wa_msg_id: string;
}

export interface ChatInfo {
  chat_id: string;
  name: string;
  is_group: boolean;
  unread_count: number;
}

export interface ContactMatch {
  id: string;
  name: string;
}

export interface MessageStats {
  total: number;
  by_contact: Array<{
    sender_name: string;
    count: number;
  }>;
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "feat: add shared type definitions"
```

---

### Task 3: Database Module

**Files:**
- Create: `src/database.ts`
- Create: `src/__tests__/database.test.ts`

- [ ] **Step 1: Write database tests**

Create `src/__tests__/database.test.ts`:

```typescript
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { Database } from "../database.js";
import type { Message } from "../types.js";
import fs from "fs";

const TEST_DB = "data/test-messages.db";

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    chat_id: "123@c.us",
    sender_id: "456@c.us",
    sender_name: "John",
    content: "Hello",
    direction: "incoming",
    is_group: false,
    timestamp: Date.now(),
    wa_msg_id: `msg_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

describe("Database", () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(TEST_DB);
  });

  afterEach(() => {
    db.close();
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  });

  it("inserts and retrieves a message", () => {
    const msg = makeMessage();
    db.insertMessage(msg);
    const messages = db.getMessagesByChat(msg.chat_id, 10);
    assert.strictEqual(messages.length, 1);
    assert.strictEqual(messages[0].content, "Hello");
    assert.strictEqual(messages[0].sender_name, "John");
  });

  it("deduplicates by wa_msg_id", () => {
    const msg = makeMessage({ wa_msg_id: "unique_1" });
    db.insertMessage(msg);
    db.insertMessage(msg);
    const messages = db.getMessagesByChat(msg.chat_id, 10);
    assert.strictEqual(messages.length, 1);
  });

  it("retrieves messages ordered by timestamp", () => {
    db.insertMessage(makeMessage({ content: "first", timestamp: 100, wa_msg_id: "m1" }));
    db.insertMessage(makeMessage({ content: "second", timestamp: 200, wa_msg_id: "m2" }));
    db.insertMessage(makeMessage({ content: "third", timestamp: 300, wa_msg_id: "m3" }));
    const messages = db.getMessagesByChat("123@c.us", 10);
    assert.strictEqual(messages[0].content, "first");
    assert.strictEqual(messages[2].content, "third");
  });

  it("limits message count", () => {
    for (let i = 0; i < 5; i++) {
      db.insertMessage(makeMessage({ wa_msg_id: `m_${i}`, timestamp: i }));
    }
    const messages = db.getMessagesByChat("123@c.us", 3);
    assert.strictEqual(messages.length, 3);
  });

  it("returns stats grouped by contact", () => {
    db.insertMessage(makeMessage({ sender_name: "Alice", wa_msg_id: "a1" }));
    db.insertMessage(makeMessage({ sender_name: "Alice", wa_msg_id: "a2" }));
    db.insertMessage(makeMessage({ sender_name: "Bob", wa_msg_id: "b1" }));
    const stats = db.getStats();
    assert.strictEqual(stats.total, 3);
    const alice = stats.by_contact.find((c) => c.sender_name === "Alice");
    assert.strictEqual(alice?.count, 2);
  });

  it("checks if wa_msg_id exists", () => {
    const msg = makeMessage({ wa_msg_id: "check_me" });
    assert.strictEqual(db.hasMessage("check_me"), false);
    db.insertMessage(msg);
    assert.strictEqual(db.hasMessage("check_me"), true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx tsc && node --test dist/__tests__/database.test.js`
Expected: FAIL — `Database` not found.

- [ ] **Step 3: Write database implementation**

Create `src/database.ts`:

```typescript
import BetterSqlite3 from "better-sqlite3";
import fs from "fs";
import path from "path";
import type { Message, MessageStats } from "./types.js";

export class Database {
  private db: BetterSqlite3.Database;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    this.db = new BetterSqlite3(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id       TEXT NOT NULL,
        sender_id     TEXT NOT NULL,
        sender_name   TEXT,
        content       TEXT NOT NULL,
        direction     TEXT NOT NULL,
        is_group      INTEGER DEFAULT 0,
        timestamp     INTEGER NOT NULL,
        wa_msg_id     TEXT UNIQUE,
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_chat_id ON messages(chat_id);
      CREATE INDEX IF NOT EXISTS idx_sender_id ON messages(sender_id);
      CREATE INDEX IF NOT EXISTS idx_timestamp ON messages(timestamp);
    `);
  }

  insertMessage(msg: Message): void {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO messages
        (chat_id, sender_id, sender_name, content, direction, is_group, timestamp, wa_msg_id)
      VALUES
        (@chat_id, @sender_id, @sender_name, @content, @direction, @is_group, @timestamp, @wa_msg_id)
    `);
    stmt.run({
      chat_id: msg.chat_id,
      sender_id: msg.sender_id,
      sender_name: msg.sender_name,
      content: msg.content,
      direction: msg.direction,
      is_group: msg.is_group ? 1 : 0,
      timestamp: msg.timestamp,
      wa_msg_id: msg.wa_msg_id,
    });
  }

  getMessagesByChat(chatId: string, limit: number): Message[] {
    const stmt = this.db.prepare(`
      SELECT * FROM messages
      WHERE chat_id = ?
      ORDER BY timestamp ASC
      LIMIT ?
    `);
    const rows = stmt.all(chatId, limit) as any[];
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

  getStats(): MessageStats {
    const total = (
      this.db.prepare("SELECT COUNT(*) as count FROM messages").get() as any
    ).count;

    const byContact = this.db
      .prepare(
        `SELECT sender_name, COUNT(*) as count FROM messages
         GROUP BY sender_name ORDER BY count DESC`
      )
      .all() as Array<{ sender_name: string; count: number }>;

    return { total, by_contact: byContact };
  }

  hasMessage(waMsgId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM messages WHERE wa_msg_id = ?")
      .get(waMsgId);
    return row !== undefined;
  }

  close(): void {
    this.db.close();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx tsc && node --test dist/__tests__/database.test.js`
Expected: All 6 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/database.ts src/__tests__/database.test.ts
git commit -m "feat: add database module with SQLite storage and tests"
```

---

### Task 4: Browser Module

**Files:**
- Create: `src/browser.ts`

- [ ] **Step 1: Write browser module**

```typescript
import { chromium, type BrowserContext, type Page } from "playwright";
import path from "path";

const SESSION_DIR = path.resolve(".wa-session");
const WHATSAPP_URL = "https://web.whatsapp.com/";

export interface BrowserInstance {
  context: BrowserContext;
  page: Page;
}

export async function launchBrowser(): Promise<BrowserInstance> {
  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false,
    channel: "chrome",
    args: ["--disable-blink-features=AutomationControlled"],
    viewport: { width: 1280, height: 800 },
  });

  const page = context.pages()[0] || (await context.newPage());
  await page.goto(WHATSAPP_URL, { waitUntil: "domcontentloaded" });

  return { context, page };
}

export function onPageCrash(page: Page, callback: () => void): void {
  page.on("crash", callback);
  page.on("close", callback);
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/browser.ts
git commit -m "feat: add browser module with persistent context"
```

---

### Task 5: WhatsApp Module

**Files:**
- Create: `src/whatsapp.ts`

- [ ] **Step 1: Write whatsapp module**

```typescript
import type { Page } from "playwright";
import { createRequire } from "module";
import type { Message, ChatInfo, ContactMatch } from "./types.js";

const require = createRequire(import.meta.url);

export async function injectWaJs(page: Page): Promise<void> {
  const waJsPath = require.resolve("@wppconnect/wa-js");
  await page.addScriptTag({ path: waJsPath });
  await page.waitForFunction(() => (window as any).WPP?.isReady, null, {
    timeout: 60_000,
  });
}

export async function waitForAuth(page: Page): Promise<boolean> {
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );
  if (isAuth) return true;

  console.log("Please scan the QR code in the browser...");
  await page.waitForFunction(
    () => (window as any).WPP.conn.isAuthenticated(),
    null,
    { timeout: 120_000 }
  );
  return true;
}

export async function startMessageListener(
  page: Page,
  onMessage: (msg: Message) => void
): Promise<void> {
  await page.exposeFunction("__onWaMessage", (raw: any) => {
    const msg: Message = {
      chat_id: raw.chat_id,
      sender_id: raw.sender_id,
      sender_name: raw.sender_name,
      content: raw.content,
      direction: raw.direction,
      is_group: raw.is_group,
      timestamp: raw.timestamp,
      wa_msg_id: raw.wa_msg_id,
    };
    onMessage(msg);
  });

  await page.evaluate(() => {
    const WPP = (window as any).WPP;
    WPP.on("chat.new_message", (msg: any) => {
      if (msg.type === "protocol" || msg.isStatusV3) return;

      const isFromMe = msg.id?.fromMe || false;
      let content: string;
      if (msg.type === "chat") {
        content = msg.body || "";
      } else {
        const typeMap: Record<string, string> = {
          image: "[Image]",
          video: "[Video]",
          audio: "[Audio]",
          ptt: "[Voice]",
          document: "[Document]",
          sticker: "[Sticker]",
          location: "[Location]",
          vcard: "[Contact]",
        };
        content = typeMap[msg.type] || `[${msg.type}]`;
      }

      if (!content) return;

      (window as any).__onWaMessage({
        chat_id: msg.from?.toString() || msg.chatId?.toString() || "",
        sender_id: msg.sender?.toString() || msg.from?.toString() || "",
        sender_name: msg.notifyName || msg.senderName || null,
        content,
        direction: isFromMe ? "outgoing" : "incoming",
        is_group: msg.isGroupMsg || false,
        timestamp: (msg.t || Math.floor(Date.now() / 1000)) * 1000,
        wa_msg_id: msg.id?.id || msg.id?._serialized || "",
      });
    });
  });
}

export async function sendMessage(
  page: Page,
  chatId: string,
  text: string
): Promise<Message> {
  const result = await page.evaluate(
    async ({ chatId, text }) => {
      const WPP = (window as any).WPP;
      const sent = await WPP.chat.sendTextMessage(chatId, text);
      return {
        wa_msg_id: sent.id?.id || sent.id?._serialized || "",
        timestamp: (sent.t || Math.floor(Date.now() / 1000)) * 1000,
      };
    },
    { chatId, text }
  );

  return {
    chat_id: chatId,
    sender_id: "me",
    sender_name: "Me",
    content: text,
    direction: "outgoing",
    is_group: chatId.endsWith("@g.us"),
    timestamp: result.timestamp,
    wa_msg_id: result.wa_msg_id,
  };
}

export async function listChats(page: Page): Promise<ChatInfo[]> {
  return page.evaluate(async () => {
    const WPP = (window as any).WPP;
    const chats = await WPP.chat.list();
    return chats.slice(0, 30).map((chat: any) => ({
      chat_id: chat.id?.toString() || "",
      name: chat.name || chat.formattedTitle || chat.id?.toString() || "",
      is_group: chat.isGroup || false,
      unread_count: chat.unreadCount || 0,
    }));
  });
}

export async function getRecentMessages(
  page: Page,
  chatId: string,
  count: number
): Promise<Message[]> {
  return page.evaluate(
    async ({ chatId, count }) => {
      const WPP = (window as any).WPP;
      const msgs = await WPP.chat.getMessages(chatId, { count });
      return msgs
        .filter((m: any) => m.type !== "protocol" && !m.isStatusV3)
        .map((m: any) => {
          const isFromMe = m.id?.fromMe || false;
          let content: string;
          if (m.type === "chat") {
            content = m.body || "";
          } else {
            const typeMap: Record<string, string> = {
              image: "[Image]",
              video: "[Video]",
              audio: "[Audio]",
              ptt: "[Voice]",
              document: "[Document]",
              sticker: "[Sticker]",
              location: "[Location]",
              vcard: "[Contact]",
            };
            content = typeMap[m.type] || `[${m.type}]`;
          }
          return {
            chat_id: chatId,
            sender_id: m.sender?.toString() || m.from?.toString() || "",
            sender_name: m.notifyName || m.senderName || null,
            content: content || "",
            direction: isFromMe ? "outgoing" : "incoming",
            is_group: m.isGroupMsg || false,
            timestamp: (m.t || 0) * 1000,
            wa_msg_id: m.id?.id || m.id?._serialized || "",
          };
        });
    },
    { chatId, count }
  );
}

export async function findContact(
  page: Page,
  query: string
): Promise<ContactMatch[]> {
  return page.evaluate(async (query) => {
    const WPP = (window as any).WPP;
    const contacts = await WPP.contact.list();
    const lower = query.toLowerCase();
    return contacts
      .filter((c: any) => {
        const name = (c.name || c.pushname || c.formattedName || "").toLowerCase();
        return name.includes(lower);
      })
      .slice(0, 10)
      .map((c: any) => ({
        id: c.id?.toString() || "",
        name: c.name || c.pushname || c.formattedName || c.id?.toString() || "",
      }));
  }, query);
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/whatsapp.ts
git commit -m "feat: add whatsapp module with wa-js injection and message APIs"
```

---

### Task 6: CLI Module

**Files:**
- Create: `src/cli.ts`

- [ ] **Step 1: Write CLI module**

```typescript
import readline from "readline";
import type { Page } from "playwright";
import type { Database } from "./database.js";
import {
  sendMessage,
  listChats,
  findContact,
  getRecentMessages,
} from "./whatsapp.js";

const HELP_TEXT = `
Commands:
  /send <contact> <message>   Send a message to a contact
  /chats                      List recent chats
  /history <contact> [count]  View conversation history (default: 20)
  /stats                      Show message statistics
  /help                       Show this help
  /quit                       Exit program
`.trim();

export function startCli(page: Page, db: Database): void {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "whatsapp> ",
  });

  console.log("\nWhatsApp Bot ready. Type /help for commands.\n");
  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) {
      rl.prompt();
      return;
    }

    try {
      await handleCommand(input, page, db);
    } catch (err) {
      console.error("Error:", (err as Error).message);
    }

    rl.prompt();
  });

  rl.on("close", () => {
    console.log("\nGoodbye!");
    process.exit(0);
  });
}

async function handleCommand(
  input: string,
  page: Page,
  db: Database
): Promise<void> {
  const parts = input.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  switch (cmd) {
    case "/send":
      await handleSend(parts.slice(1), page, db);
      break;
    case "/chats":
      await handleChats(page);
      break;
    case "/history":
      await handleHistory(parts.slice(1), page, db);
      break;
    case "/stats":
      handleStats(db);
      break;
    case "/help":
      console.log(HELP_TEXT);
      break;
    case "/quit":
      process.exit(0);
      break;
    default:
      console.log(`Unknown command: ${cmd}. Type /help for commands.`);
  }
}

async function handleSend(
  args: string[],
  page: Page,
  db: Database
): Promise<void> {
  if (args.length < 2) {
    console.log("Usage: /send <contact> <message>");
    return;
  }

  const contactQuery = args[0];
  const text = args.slice(1).join(" ");

  const matches = await findContact(page, contactQuery);
  if (matches.length === 0) {
    console.log(`No contact found matching "${contactQuery}".`);
    return;
  }

  let target = matches[0];
  if (matches.length > 1) {
    console.log("Multiple contacts found:");
    matches.forEach((m, i) => console.log(`  ${i + 1}. ${m.name} (${m.id})`));
    console.log(`Sending to: ${target.name}`);
  }

  const msg = await sendMessage(page, target.id, text);
  db.insertMessage(msg);
  console.log(`Sent to ${target.name}: ${text}`);
}

async function handleChats(page: Page): Promise<void> {
  const chats = await listChats(page);
  if (chats.length === 0) {
    console.log("No chats found.");
    return;
  }

  console.log("\nRecent chats:");
  for (const chat of chats) {
    const unread = chat.unread_count > 0 ? ` (${chat.unread_count} unread)` : "";
    const type = chat.is_group ? "[Group]" : "";
    console.log(`  ${type} ${chat.name}${unread}`);
  }
}

async function handleHistory(
  args: string[],
  page: Page,
  db: Database
): Promise<void> {
  if (args.length < 1) {
    console.log("Usage: /history <contact> [count]");
    return;
  }

  const contactQuery = args[0];
  const count = parseInt(args[1]) || 20;

  const matches = await findContact(page, contactQuery);
  if (matches.length === 0) {
    console.log(`No contact found matching "${contactQuery}".`);
    return;
  }

  const target = matches[0];

  // Try DB first
  let messages = db.getMessagesByChat(target.id, count);

  // If DB is empty for this chat, pull from WhatsApp
  if (messages.length === 0) {
    console.log("No local history, fetching from WhatsApp...");
    messages = await getRecentMessages(page, target.id, count);
    for (const msg of messages) {
      db.insertMessage(msg);
    }
  }

  if (messages.length === 0) {
    console.log(`No messages found with ${target.name}.`);
    return;
  }

  console.log(`\nHistory with ${target.name} (${messages.length} messages):\n`);
  for (const msg of messages) {
    const time = new Date(msg.timestamp).toLocaleString();
    const sender = msg.direction === "outgoing" ? "You" : (msg.sender_name || msg.sender_id);
    console.log(`  [${time}] ${sender}: ${msg.content}`);
  }
}

function handleStats(db: Database): void {
  const stats = db.getStats();
  console.log(`\nTotal messages: ${stats.total}\n`);

  if (stats.by_contact.length === 0) {
    console.log("No message data yet.");
    return;
  }

  console.log("Messages by contact:");
  for (const entry of stats.by_contact) {
    console.log(`  ${entry.sender_name || "Unknown"}: ${entry.count}`);
  }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npx tsc`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/cli.ts
git commit -m "feat: add CLI module with interactive commands"
```

---

### Task 7: Entry Point & Startup Sync

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Write entry point**

```typescript
import { launchBrowser, onPageCrash } from "./browser.js";
import { injectWaJs, waitForAuth, startMessageListener, listChats, getRecentMessages } from "./whatsapp.js";
import { Database } from "./database.js";
import { startCli } from "./cli.js";

async function syncRecentMessages(page: any, db: Database): Promise<void> {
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
  console.log("Starting WhatsApp Bot...\n");

  // 1. Launch browser
  console.log("Launching browser...");
  const { page } = await launchBrowser();

  // 2. Inject wa-js
  console.log("Injecting wa-js...");
  await injectWaJs(page);

  // 3. Wait for authentication
  const authed = await waitForAuth(page);
  if (!authed) {
    console.error("Authentication failed. Exiting.");
    process.exit(1);
  }
  console.log("Authenticated successfully.\n");

  // 4. Initialize database
  const db = new Database("data/messages.db");

  // 5. Sync recent messages
  await syncRecentMessages(page, db);

  // 6. Start message listener
  await startMessageListener(page, (msg) => {
    db.insertMessage(msg);
    if (msg.direction === "incoming") {
      const sender = msg.sender_name || msg.sender_id;
      console.log(`\n[New Message] ${sender}: ${msg.content}`);
      process.stdout.write("whatsapp> ");
    }
  });
  console.log("Message listener active.\n");

  // 7. Handle page crash
  onPageCrash(page, () => {
    console.error("\nBrowser page crashed or closed. Please restart the bot.");
    db.close();
    process.exit(1);
  });

  // 8. Start CLI
  startCli(page, db);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
```

- [ ] **Step 2: Build and verify**

Run: `npx tsc`
Expected: No errors. All files compiled to `dist/`.

- [ ] **Step 3: Commit**

```bash
git add src/index.ts
git commit -m "feat: add entry point with startup sync and message listener"
```

---

### Task 8: Install Playwright Browser & End-to-End Smoke Test

- [ ] **Step 1: Install Chromium for Playwright**

Run: `npx playwright install chromium`
Expected: Chromium browser downloaded.

- [ ] **Step 2: Build and run the bot**

Run: `npm run dev`
Expected:
1. Browser opens with WhatsApp Web
2. QR code appears (first run) — scan it with your phone
3. After scan: "Authenticated successfully." prints
4. "Syncing recent messages..." prints
5. "Message listener active." prints
6. `whatsapp>` prompt appears

- [ ] **Step 3: Test CLI commands**

In the prompt:
1. Type `/help` — should print command list
2. Type `/chats` — should list recent chats
3. Type `/stats` — should show message counts
4. Type `/quit` — should exit

- [ ] **Step 4: Test message send (with a test contact)**

1. Run `npm run dev` again (session persisted, no QR needed)
2. Type `/send <your_test_contact_name> test message from bot`
3. Verify the message appears in WhatsApp on your phone

- [ ] **Step 5: Test message receive**

1. Send a message from your phone to the account running the bot
2. Verify `[New Message] <sender>: <content>` prints in the terminal

- [ ] **Step 6: Test history**

1. Type `/history <contact_name>`
2. Verify conversation history prints

- [ ] **Step 7: Commit final state**

```bash
git add -A
git commit -m "feat: complete WhatsApp bot v1 — receive, store, send messages via CLI"
```
