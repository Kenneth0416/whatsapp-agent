# Electron Desktop GUI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Electron desktop app with split-screen WhatsApp Web (left) + Pi Agent chat (right, React, light bubble style), replacing Playwright with Electron's native Chromium.

**Architecture:** Single Electron window. A `BrowserView` loads WhatsApp Web on the left. The main `BrowserWindow` loads a React app (Vite-bundled) on the right. Main process runs pi-agent-core with WhatsApp tools that call `webContents.executeJavaScript()` instead of Playwright's `page.evaluate()`. IPC bridges main ↔ renderer for agent events and user input.

**Tech Stack:** Electron, React 19, Vite, TypeBox, pi-agent-core, pi-ai (MiMo-V2.5), better-sqlite3, @wppconnect/wa-js

**Spec:** `docs/superpowers/specs/2026-06-08-electron-gui-design.md`

---

## File Structure

```
pi-version/
├── package.json                          (rewrite — Electron + React deps, new scripts)
├── tsconfig.json                         (rewrite — main process, exclude renderer)
├── vite.config.ts                        (create — renderer build config)
├── src/
│   ├── shared/
│   │   ├── types.ts                      (move from src/types.ts, add IPC payload types)
│   │   └── ipc-channels.ts              (create — channel name constants)
│   ├── main/
│   │   ├── main.ts                       (create — Electron entry, window/view management)
│   │   ├── whatsapp-bridge.ts            (create — replaces browser.ts + whatsapp.ts)
│   │   ├── agent-runtime.ts              (create — pi-agent-core wrapper + IPC)
│   │   ├── database.ts                   (move from src/database.ts, unchanged)
│   │   ├── tools.ts                      (adapt from src/tools.ts — Page → WhatsAppBridge)
│   │   ├── preload-whatsapp.ts           (create — BrowserView preload for wa-js IPC)
│   │   └── preload-renderer.ts           (create — renderer preload, electronAPI)
│   └── renderer/
│       ├── index.html                    (create — Vite entry HTML)
│       ├── main.tsx                      (create — React root mount)
│       ├── App.tsx                       (create — layout + state management)
│       ├── App.css                       (create — light bubble theme styles)
│       ├── electron.d.ts                 (create — window.electronAPI type declaration)
│       └── components/
│           ├── Header.tsx                (create — model name, status dot, WA status)
│           ├── MessageList.tsx           (create — scrollable list, bubbles, tool badges)
│           ├── InputBar.tsx              (create — text input + send button)
│           └── ResizeHandle.tsx          (create — draggable split handle)

Files to delete after migration:
- src/browser.ts
- src/whatsapp.ts
- src/types.ts
- src/database.ts
- src/tools.ts
- src/index.ts
- src/login.ts
- src/cli-entry.ts (if present)
- src/cli.ts (if present)
```

---

### Task 1: Project Setup — package.json, tsconfigs, Vite

**Files:**
- Rewrite: `pi-version/package.json`
- Rewrite: `pi-version/tsconfig.json`
- Create: `pi-version/vite.config.ts`

- [ ] **Step 1: Rewrite package.json**

```json
{
  "name": "whatsapp-pi-agent",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "main": "dist/main/main.js",
  "scripts": {
    "dev": "concurrently \"npm run dev:renderer\" \"npm run dev:main\"",
    "dev:renderer": "vite",
    "dev:main": "tsc && electron .",
    "build": "tsc && vite build",
    "start": "tsc && vite build && electron .",
    "package": "npm run build && electron-builder"
  },
  "dependencies": {
    "@earendil-works/pi-agent-core": "^0.78.1",
    "@earendil-works/pi-ai": "^0.78.1",
    "@wppconnect/wa-js": "^4.3.0",
    "better-sqlite3": "^11.0.0",
    "typebox": "^1.1.38"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "@types/node": "^22.0.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.4.0",
    "concurrently": "^9.0.0",
    "electron": "^35.0.0",
    "electron-builder": "^26.0.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "typescript": "^5.8.0",
    "vite": "^6.0.0"
  }
}
```

- [ ] **Step 2: Rewrite tsconfig.json for main process**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "jsx": "react-jsx"
  },
  "include": ["src/main/**/*", "src/shared/**/*"],
  "exclude": ["src/renderer/**/*"]
}
```

- [ ] **Step 3: Create vite.config.ts for renderer**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname, "src/renderer"),
  base: "./",
  build: {
    outDir: path.resolve(__dirname, "dist/renderer"),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "src/shared"),
    },
  },
});
```

- [ ] **Step 4: Install dependencies**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npm install`

Expected: all packages install, no errors. `electron` and `react` appear in node_modules.

- [ ] **Step 5: Commit**

```bash
git add pi-version/package.json pi-version/tsconfig.json pi-version/vite.config.ts
git commit -m "feat(pi-gui): project setup — Electron + React + Vite config"
```

---

### Task 2: Shared Types and IPC Channels

**Files:**
- Create: `src/shared/types.ts`
- Create: `src/shared/ipc-channels.ts`

- [ ] **Step 1: Create src/shared/types.ts**

Move existing types from `src/types.ts` and add IPC payload types:

```ts
// --- WhatsApp domain types (unchanged) ---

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
    sender_id: string;
    sender_name: string;
    count: number;
  }>;
}

// --- IPC payload types ---

export type WhatsAppStatus = "authenticating" | "authenticated" | "syncing" | "ready" | "crashed";

export interface AgentReadyPayload {
  model: string;
}

export interface AgentErrorPayload {
  message: string;
}

export interface WhatsAppStatusPayload {
  status: WhatsAppStatus;
}

export interface NewMessagePayload {
  sender_name: string | null;
  content: string;
  chat_id: string;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

export interface ToolCallInfo {
  id: string;
  toolName: string;
  args: unknown;
  status: "running" | "done" | "error";
}

export interface AgentEventPayload {
  type: "message_start" | "message_update" | "message_end" | "tool_start" | "tool_end" | "agent_end";
  chatMessage?: ChatMessage;
  toolCall?: ToolCallInfo;
  text?: string;
}
```

- [ ] **Step 2: Create src/shared/ipc-channels.ts**

```ts
export const IPC = {
  // Renderer → Main
  AGENT_PROMPT: "agent:prompt",
  AGENT_ABORT: "agent:abort",
  RESIZE_SET_SPLIT: "resize:set-split",

  // Main → Renderer
  AGENT_EVENT: "agent:event",
  AGENT_READY: "agent:ready",
  AGENT_ERROR: "agent:error",
  WHATSAPP_STATUS: "whatsapp:status",
  WHATSAPP_NEW_MESSAGE: "whatsapp:new-message",
} as const;
```

- [ ] **Step 3: Commit**

```bash
git add pi-version/src/shared/
git commit -m "feat(pi-gui): shared types and IPC channel constants"
```

---

### Task 3: Preload Scripts

**Files:**
- Create: `src/main/preload-whatsapp.ts`
- Create: `src/main/preload-renderer.ts`

- [ ] **Step 1: Create preload-whatsapp.ts**

This runs in the BrowserView (WhatsApp Web) context. It exposes a bridge so the injected wa-js message listener can send data to the main process.

```ts
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("__waMessageBridge", (data: unknown) => {
  ipcRenderer.send("wa:new-message-raw", data);
});
```

- [ ] **Step 2: Create preload-renderer.ts**

This runs in the main window renderer (React). Exposes typed IPC methods.

```ts
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  sendPrompt: (text: string) => ipcRenderer.invoke("agent:prompt", text),
  abortAgent: () => ipcRenderer.invoke("agent:abort"),
  setSplitRatio: (ratio: number) => ipcRenderer.send("resize:set-split", ratio),

  onAgentEvent: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:event", handler);
    return () => ipcRenderer.removeListener("agent:event", handler);
  },
  onAgentReady: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:ready", handler);
    return () => ipcRenderer.removeListener("agent:ready", handler);
  },
  onAgentError: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("agent:error", handler);
    return () => ipcRenderer.removeListener("agent:error", handler);
  },
  onWhatsAppStatus: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("whatsapp:status", handler);
    return () => ipcRenderer.removeListener("whatsapp:status", handler);
  },
  onNewMessage: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("whatsapp:new-message", handler);
    return () => ipcRenderer.removeListener("whatsapp:new-message", handler);
  },
});
```

- [ ] **Step 3: Commit**

```bash
git add pi-version/src/main/preload-whatsapp.ts pi-version/src/main/preload-renderer.ts
git commit -m "feat(pi-gui): preload scripts for WhatsApp BrowserView and renderer"
```

---

### Task 4: WhatsApp Bridge — Port Playwright to Electron

**Files:**
- Create: `src/main/whatsapp-bridge.ts`

This is the biggest single-file change. Ports every function from `whatsapp.ts` + `browser.ts` to use Electron's `webContents.executeJavaScript()` instead of Playwright's `page.evaluate()`.

- [ ] **Step 1: Create whatsapp-bridge.ts**

```ts
import type { WebContents } from "electron";
import { createRequire } from "module";
import { readFileSync } from "fs";
import type { Message, ChatInfo, ContactMatch } from "../shared/types.js";

const require = createRequire(import.meta.url);

const MESSAGE_TYPE_MAP: Record<string, string> = {
  image: "[Image]",
  video: "[Video]",
  audio: "[Audio]",
  ptt: "[Voice]",
  document: "[Document]",
  sticker: "[Sticker]",
  location: "[Location]",
  vcard: "[Contact]",
};

export interface WhatsAppBridge {
  injectWaJs(): Promise<void>;
  isAuthenticated(): Promise<boolean>;
  waitForAuth(timeoutMs?: number): Promise<boolean>;
  startMessageListener(onMessage: (msg: Message) => void): Promise<void>;
  sendMessage(chatId: string, text: string): Promise<Message>;
  listChats(): Promise<ChatInfo[]>;
  getRecentMessages(chatId: string, count: number): Promise<Message[]>;
  findContact(query: string): Promise<ContactMatch[]>;
  logout(): Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function poll(
  wc: WebContents,
  code: string,
  timeoutMs: number,
  intervalMs = 500
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await wc.executeJavaScript(code);
    if (result) return true;
    await sleep(intervalMs);
  }
  return false;
}

export function createWhatsAppBridge(wc: WebContents): WhatsAppBridge {
  return {
    async injectWaJs() {
      const appReady = await poll(
        wc,
        `(() => { const app = document.querySelector("#app"); return app && app.children.length > 0; })()`,
        60_000
      );
      if (!appReady) throw new Error("WhatsApp Web failed to load");

      const waJsPath = require.resolve("@wppconnect/wa-js");
      const waJsCode = readFileSync(waJsPath, "utf-8");
      await wc.executeJavaScript(waJsCode);

      const wppReady = await poll(
        wc,
        `(() => { const wpp = window.WPP; if (!wpp) return false; return wpp.isReady || (wpp.loader && wpp.loader.isReady); })()`,
        60_000
      );
      if (!wppReady) throw new Error("WPP failed to initialize");
    },

    async isAuthenticated() {
      return wc.executeJavaScript(`window.WPP.conn.isAuthenticated()`);
    },

    async waitForAuth(timeoutMs = 120_000) {
      const authed = await poll(wc, `window.WPP.conn.isAuthenticated()`, timeoutMs, 1000);
      return authed;
    },

    async startMessageListener(onMessage) {
      const typeMapJson = JSON.stringify(MESSAGE_TYPE_MAP);
      await wc.executeJavaScript(`
        (() => {
          const typeMap = ${typeMapJson};
          window.WPP.on("chat.new_message", (msg) => {
            if (msg.type === "protocol" || msg.isStatusV3) return;
            const isFromMe = msg.id?.fromMe || false;
            let content;
            if (msg.type === "chat") {
              content = msg.body || "";
            } else {
              content = typeMap[msg.type] || ("[" + msg.type + "]");
            }
            window.__waMessageBridge({
              chat_id: (msg.from && msg.from.toString()) || (msg.chatId && msg.chatId.toString()) || "",
              sender_id: (msg.sender && msg.sender._serialized) || (msg.sender && msg.sender.id && msg.sender.id.toString()) || (msg.from && msg.from.toString()) || "",
              sender_name: msg.notifyName || msg.senderName || null,
              content: content,
              direction: isFromMe ? "outgoing" : "incoming",
              is_group: msg.isGroupMsg || false,
              timestamp: (msg.t || Math.floor(Date.now() / 1000)) * 1000,
              wa_msg_id: (msg.id && msg.id.id) || (msg.id && msg.id._serialized) || "",
            });
          });
        })()
      `);

      wc.ipc.on("wa:new-message-raw", (_event: unknown, raw: any) => {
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
    },

    async sendMessage(chatId, text) {
      const result = await wc.executeJavaScript(`
        (async () => {
          const sent = await window.WPP.chat.sendTextMessage(${JSON.stringify(chatId)}, ${JSON.stringify(text)});
          return {
            wa_msg_id: (sent.id && sent.id.id) || (sent.id && sent.id._serialized) || "",
            timestamp: (sent.t || Math.floor(Date.now() / 1000)) * 1000,
          };
        })()
      `);
      return {
        chat_id: chatId,
        sender_id: "me",
        sender_name: "Me",
        content: text,
        direction: "outgoing" as const,
        is_group: chatId.endsWith("@g.us"),
        timestamp: result.timestamp,
        wa_msg_id: result.wa_msg_id,
      };
    },

    async listChats() {
      return wc.executeJavaScript(`
        (async () => {
          const chats = await window.WPP.chat.list();
          return chats.slice(0, 30).map((chat) => ({
            chat_id: (chat.id && chat.id.toString()) || "",
            name: chat.name || chat.formattedTitle || (chat.id && chat.id.toString()) || "",
            is_group: chat.isGroup || false,
            unread_count: chat.unreadCount || 0,
          }));
        })()
      `);
    },

    async getRecentMessages(chatId, count) {
      const typeMapJson = JSON.stringify(MESSAGE_TYPE_MAP);
      return wc.executeJavaScript(`
        (async () => {
          const typeMap = ${typeMapJson};
          const msgs = await window.WPP.chat.getMessages(${JSON.stringify(chatId)}, { count: ${count} });
          return msgs
            .filter((m) => m.type !== "protocol" && !m.isStatusV3)
            .map((m) => {
              const isFromMe = m.id?.fromMe || false;
              let content;
              if (m.type === "chat") { content = m.body || ""; }
              else { content = typeMap[m.type] || ("[" + m.type + "]"); }
              return {
                chat_id: ${JSON.stringify(chatId)},
                sender_id: (m.sender && m.sender._serialized) || (m.sender && m.sender.id && m.sender.id.toString()) || (m.from && m.from.toString()) || "",
                sender_name: m.notifyName || m.senderName || null,
                content: content || "",
                direction: isFromMe ? "outgoing" : "incoming",
                is_group: m.isGroupMsg || false,
                timestamp: (m.t || Math.floor(Date.now() / 1000)) * 1000,
                wa_msg_id: (m.id && m.id.id) || (m.id && m.id._serialized) || "",
              };
            });
        })()
      `);
    },

    async findContact(query) {
      return wc.executeJavaScript(`
        (async () => {
          const contacts = await window.WPP.contact.list();
          const lower = ${JSON.stringify(query.toLowerCase())};
          return contacts
            .filter((c) => {
              const name = (c.name || c.pushname || c.formattedName || "").toLowerCase();
              return name.includes(lower);
            })
            .slice(0, 10)
            .map((c) => ({
              id: (c.id && c.id.toString()) || "",
              name: c.name || c.pushname || c.formattedName || (c.id && c.id.toString()) || "",
            }));
        })()
      `);
    },

    async logout() {
      await wc.executeJavaScript(`window.WPP.conn.logout()`);
    },
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add pi-version/src/main/whatsapp-bridge.ts
git commit -m "feat(pi-gui): WhatsApp bridge — Playwright replaced with Electron webContents"
```

---

### Task 5: Adapt Tools for WhatsAppBridge

**Files:**
- Create: `src/main/tools.ts`

- [ ] **Step 1: Create src/main/tools.ts**

Same tool definitions, but takes `WhatsAppBridge` instead of Playwright `Page`:

```ts
import { Type } from "typebox";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { WhatsAppBridge } from "./whatsapp-bridge.js";
import type { Database } from "./database.js";

function textResult(data: unknown): AgentToolResult<void> {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    details: undefined,
  };
}

function errorResult(error: string): AgentToolResult<void> {
  return {
    content: [{ type: "text", text: JSON.stringify({ status: "error", error }) }],
    details: undefined,
  };
}

export function createWhatsAppTools(bridge: WhatsAppBridge, db: Database): AgentTool<any>[] {
  const sendMessageTool: AgentTool<typeof SendMessageParams> = {
    name: "send_message",
    label: "Send WhatsApp Message",
    description: "Send a WhatsApp message to a contact by name",
    parameters: SendMessageParams,
    async execute(_toolCallId, { contact, message }) {
      const matches = await bridge.findContact(contact);
      if (matches.length === 0) return errorResult(`No contact found matching "${contact}"`);
      const target = matches[0];
      const msg = await bridge.sendMessage(target.id, message);
      db.insertMessage(msg);
      return textResult({ status: "ok", messageId: msg.wa_msg_id, to: target.name });
    },
  };

  const listChatsTool: AgentTool<typeof ListChatsParams> = {
    name: "list_chats",
    label: "List WhatsApp Chats",
    description: "List recent WhatsApp chats",
    parameters: ListChatsParams,
    async execute(_toolCallId, { limit }) {
      const chats = await bridge.listChats();
      return textResult({ chats: chats.slice(0, limit ?? 30) });
    },
  };

  const getHistoryTool: AgentTool<typeof GetHistoryParams> = {
    name: "get_history",
    label: "Get Chat History",
    description: "Get conversation history with a contact",
    parameters: GetHistoryParams,
    async execute(_toolCallId, { contact, limit }) {
      const matches = await bridge.findContact(contact);
      if (matches.length === 0) return errorResult(`No contact found matching "${contact}"`);
      const target = matches[0];
      const count = limit ?? 20;
      let messages = db.getMessagesByChat(target.id, count);
      if (messages.length === 0) {
        messages = await bridge.getRecentMessages(target.id, count);
        for (const msg of messages) db.insertMessage(msg);
      }
      return textResult({
        contact: target.name,
        messages: messages.map((m) => ({
          sender_name: m.sender_name,
          content: m.content,
          direction: m.direction,
          timestamp: m.timestamp,
        })),
      });
    },
  };

  const getStatsTool: AgentTool<typeof EmptyParams> = {
    name: "get_stats",
    label: "Message Statistics",
    description: "Get message statistics",
    parameters: EmptyParams,
    async execute() {
      return textResult(db.getStats());
    },
  };

  const getNewMessagesTool: AgentTool<typeof GetNewMessagesParams> = {
    name: "get_new_messages",
    label: "Get New Messages",
    description: "Get recent messages from the database. Use this to check for new incoming messages.",
    parameters: GetNewMessagesParams,
    async execute(_toolCallId, { limit }) {
      const messages = db.getRecentMessages(limit ?? 50);
      return textResult({ messages, count: messages.length });
    },
  };

  const logoutTool: AgentTool<typeof EmptyParams> = {
    name: "logout",
    label: "Logout",
    description: "Logout from WhatsApp and clear the session",
    parameters: EmptyParams,
    async execute() {
      await bridge.logout();
      return textResult({ status: "ok" });
    },
  };

  return [sendMessageTool, listChatsTool, getHistoryTool, getStatsTool, getNewMessagesTool, logoutTool];
}

const SendMessageParams = Type.Object({
  contact: Type.String({ description: "Contact name to search for" }),
  message: Type.String({ description: "Message text to send" }),
});

const ListChatsParams = Type.Object({
  limit: Type.Optional(Type.Number({ description: "Max chats to return", default: 30 })),
});

const GetHistoryParams = Type.Object({
  contact: Type.String({ description: "Contact name to search for" }),
  limit: Type.Optional(Type.Number({ description: "Number of messages to return", default: 20 })),
});

const GetNewMessagesParams = Type.Object({
  limit: Type.Optional(Type.Number({ description: "Number of recent messages to return", default: 50 })),
});

const EmptyParams = Type.Object({});
```

- [ ] **Step 2: Move database.ts to src/main/**

```bash
cp src/database.ts src/main/database.ts
```

Update the import path in `src/main/database.ts`:

Change line 4 from:
```ts
import type { Message, MessageStats } from "./types.js";
```
to:
```ts
import type { Message, MessageStats } from "../shared/types.js";
```

- [ ] **Step 3: Commit**

```bash
git add pi-version/src/main/tools.ts pi-version/src/main/database.ts
git commit -m "feat(pi-gui): tools adapted for WhatsAppBridge, database moved to main"
```

---

### Task 6: Agent Runtime — Pi Agent Wrapper with IPC

**Files:**
- Create: `src/main/agent-runtime.ts`

- [ ] **Step 1: Create agent-runtime.ts**

```ts
import { Agent } from "@earendil-works/pi-agent-core";
import { getModel } from "@earendil-works/pi-ai";
import type { BrowserWindow } from "electron";
import type { WhatsAppBridge } from "./whatsapp-bridge.js";
import { Database } from "./database.js";
import { createWhatsAppTools } from "./tools.js";
import type { AgentEventPayload } from "../shared/types.js";

const SYSTEM_PROMPT = `You are a WhatsApp assistant. You help the user manage their WhatsApp conversations.

You have tools to:
- Send messages to contacts (send_message)
- List recent chats (list_chats)
- View conversation history with a contact (get_history)
- Check for new incoming messages (get_new_messages)
- View message statistics (get_stats)

When the user asks you to do something WhatsApp-related, use the appropriate tool.
When you receive new messages, summarize them for the user.
Be concise and helpful. Respond in the same language the user uses.`;

export class AgentRuntime {
  private agent: Agent;
  private win: BrowserWindow;
  private db: Database;
  readonly modelName: string;

  constructor(win: BrowserWindow, bridge: WhatsAppBridge, db: Database) {
    this.win = win;
    this.db = db;

    const model = getModel("xiaomi", "mimo-v2.5");
    this.modelName = model.name;
    const tools = createWhatsAppTools(bridge, db);

    this.agent = new Agent({
      initialState: {
        systemPrompt: SYSTEM_PROMPT,
        model,
        tools,
      },
    });

    this.subscribeToEvents();
  }

  private send(channel: string, payload: unknown) {
    if (!this.win.isDestroyed()) {
      this.win.webContents.send(channel, payload);
    }
  }

  private subscribeToEvents() {
    let currentAssistantText = "";

    this.agent.subscribe((event) => {
      switch (event.type) {
        case "message_start":
          if (event.message.role === "assistant") {
            currentAssistantText = "";
            this.send("agent:event", {
              type: "message_start",
              chatMessage: {
                id: `assistant-${Date.now()}`,
                role: "assistant",
                content: "",
                timestamp: Date.now(),
              },
            } satisfies AgentEventPayload);
          }
          break;

        case "message_update":
          if (event.message.role === "assistant") {
            const content = (event.message as any).content;
            if (Array.isArray(content)) {
              let text = "";
              for (const block of content) {
                if (block.type === "text") text += block.text;
              }
              if (text !== currentAssistantText) {
                currentAssistantText = text;
                this.send("agent:event", {
                  type: "message_update",
                  text,
                } satisfies AgentEventPayload);
              }
            }
          }
          break;

        case "message_end":
          if (event.message.role === "assistant") {
            const content = (event.message as any).content;
            let text = "";
            if (Array.isArray(content)) {
              for (const block of content) {
                if (block.type === "text") text += block.text;
              }
            }
            this.send("agent:event", {
              type: "message_end",
              chatMessage: {
                id: `assistant-${Date.now()}`,
                role: "assistant",
                content: text,
                timestamp: Date.now(),
              },
            } satisfies AgentEventPayload);
            currentAssistantText = "";
          }
          break;

        case "tool_execution_start":
          this.send("agent:event", {
            type: "tool_start",
            toolCall: {
              id: event.toolCallId,
              toolName: event.toolName,
              args: event.args,
              status: "running",
            },
          } satisfies AgentEventPayload);
          break;

        case "tool_execution_end":
          this.send("agent:event", {
            type: "tool_end",
            toolCall: {
              id: event.toolCallId,
              toolName: event.toolName,
              args: null,
              status: event.isError ? "error" : "done",
            },
          } satisfies AgentEventPayload);
          break;

        case "agent_end":
          this.send("agent:event", { type: "agent_end" } satisfies AgentEventPayload);
          break;
      }
    });
  }

  async prompt(text: string): Promise<void> {
    try {
      await this.agent.prompt(text);
    } catch (err) {
      this.send("agent:error", { message: (err as Error).message });
    }
  }

  close() {
    this.db.close();
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add pi-version/src/main/agent-runtime.ts
git commit -m "feat(pi-gui): agent runtime — pi-agent-core wrapper with IPC event forwarding"
```

---

### Task 7: Electron Main Process

**Files:**
- Create: `src/main/main.ts`

- [ ] **Step 1: Create main.ts**

```ts
import { app, BrowserWindow, BrowserView, ipcMain, session } from "electron";
import path from "path";
import { readFileSync } from "fs";
import { createWhatsAppBridge } from "./whatsapp-bridge.js";
import { Database } from "./database.js";
import { AgentRuntime } from "./agent-runtime.js";

// Load .env
try {
  const envPath = path.resolve(app.getAppPath(), ".env");
  const envContent = readFileSync(envPath, "utf-8");
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  }
} catch {}

const WHATSAPP_URL = "https://web.whatsapp.com/";
let mainWindow: BrowserWindow;
let waView: BrowserView;
let agentRuntime: AgentRuntime;
let splitRatio = 0.6;

function getPreloadPath(name: string): string {
  return path.join(app.getAppPath(), "dist", "main", name);
}

function getRendererPath(): string {
  const devPath = path.join(app.getAppPath(), "src", "renderer", "index.html");
  const prodPath = path.join(app.getAppPath(), "dist", "renderer", "index.html");
  try {
    readFileSync(prodPath);
    return prodPath;
  } catch {
    return devPath;
  }
}

function updateLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const waWidth = Math.round(width * splitRatio);

  if (waView) {
    waView.setBounds({ x: 0, y: 0, width: waWidth, height });
  }
}

async function createWindow() {
  const waSession = session.fromPartition("persist:whatsapp");

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: getPreloadPath("preload-renderer.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Load React renderer in main window
  const rendererPath = getRendererPath();
  if (rendererPath.startsWith("http")) {
    await mainWindow.loadURL(rendererPath);
  } else {
    await mainWindow.loadFile(rendererPath);
  }

  // Create BrowserView for WhatsApp Web
  waView = new BrowserView({
    webPreferences: {
      preload: getPreloadPath("preload-whatsapp.js"),
      contextIsolation: true,
      nodeIntegration: false,
      session: waSession,
    },
  });

  mainWindow.setBrowserView(waView);
  updateLayout();

  mainWindow.on("resize", updateLayout);

  // Navigate WhatsApp
  mainWindow.webContents.send("whatsapp:status", { status: "authenticating" });
  await waView.webContents.loadURL(WHATSAPP_URL);

  // Initialize WhatsApp bridge
  const bridge = createWhatsAppBridge(waView.webContents);

  try {
    await bridge.injectWaJs();
    const isAuth = await bridge.isAuthenticated();

    if (!isAuth) {
      mainWindow.webContents.send("whatsapp:status", { status: "authenticating" });
      const authed = await bridge.waitForAuth();
      if (!authed) {
        mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
        return;
      }
    }

    mainWindow.webContents.send("whatsapp:status", { status: "authenticated" });
    mainWindow.webContents.send("whatsapp:status", { status: "syncing" });

    // Initialize database
    const db = new Database("data/messages.db");

    // Sync recent messages
    const chats = await bridge.listChats();
    for (const chat of chats.slice(0, 10)) {
      const messages = await bridge.getRecentMessages(chat.chat_id, 50);
      for (const msg of messages) {
        if (!db.hasMessage(msg.wa_msg_id)) db.insertMessage(msg);
      }
    }

    // Start message listener
    await bridge.startMessageListener((msg) => {
      db.insertMessage(msg);
      if (msg.direction === "incoming") {
        mainWindow.webContents.send("whatsapp:new-message", {
          sender_name: msg.sender_name,
          content: msg.content,
          chat_id: msg.chat_id,
          timestamp: msg.timestamp,
        });
      }
    });

    // Initialize agent
    agentRuntime = new AgentRuntime(mainWindow, bridge, db);
    mainWindow.webContents.send("agent:ready", { model: agentRuntime.modelName });
    mainWindow.webContents.send("whatsapp:status", { status: "ready" });

    // Handle crash
    waView.webContents.on("crashed", () => {
      mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
    });

  } catch (err) {
    mainWindow.webContents.send("agent:error", { message: (err as Error).message });
  }
}

// IPC handlers
ipcMain.handle("agent:prompt", async (_event, text: string) => {
  if (agentRuntime) await agentRuntime.prompt(text);
});

ipcMain.handle("agent:abort", async () => {
  // Future: implement abort via agent.abort() if available
});

ipcMain.on("resize:set-split", (_event, ratio: number) => {
  splitRatio = Math.max(0.2, Math.min(0.8, ratio));
  updateLayout();
});

// App lifecycle
app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (agentRuntime) agentRuntime.close();
  app.quit();
});
```

- [ ] **Step 2: Verify main process compiles**

Run: `cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version && npx tsc --noEmit`

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add pi-version/src/main/main.ts
git commit -m "feat(pi-gui): Electron main process — window, BrowserView, IPC, agent init"
```

---

### Task 8: React Renderer — Type Declaration and Entry

**Files:**
- Create: `src/renderer/electron.d.ts`
- Create: `src/renderer/index.html`
- Create: `src/renderer/main.tsx`

- [ ] **Step 1: Create electron.d.ts**

```ts
interface ElectronAPI {
  sendPrompt: (text: string) => Promise<void>;
  abortAgent: () => Promise<void>;
  setSplitRatio: (ratio: number) => void;
  onAgentEvent: (callback: (payload: import("../shared/types").AgentEventPayload) => void) => () => void;
  onAgentReady: (callback: (payload: import("../shared/types").AgentReadyPayload) => void) => () => void;
  onAgentError: (callback: (payload: import("../shared/types").AgentErrorPayload) => void) => () => void;
  onWhatsAppStatus: (callback: (payload: import("../shared/types").WhatsAppStatusPayload) => void) => () => void;
  onNewMessage: (callback: (payload: import("../shared/types").NewMessagePayload) => void) => () => void;
}

interface Window {
  electronAPI: ElectronAPI;
}
```

- [ ] **Step 2: Create index.html**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WhatsApp Pi Agent</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="./main.tsx"></script>
</body>
</html>
```

- [ ] **Step 3: Create main.tsx**

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./App.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
```

- [ ] **Step 4: Commit**

```bash
git add pi-version/src/renderer/
git commit -m "feat(pi-gui): renderer entry — index.html, main.tsx, electron type declaration"
```

---

### Task 9: React Components — Header, MessageList, InputBar

**Files:**
- Create: `src/renderer/App.tsx`
- Create: `src/renderer/App.css`
- Create: `src/renderer/components/Header.tsx`
- Create: `src/renderer/components/MessageList.tsx`
- Create: `src/renderer/components/InputBar.tsx`
- Create: `src/renderer/components/ResizeHandle.tsx`

- [ ] **Step 1: Create Header.tsx**

```tsx
import type { WhatsAppStatus } from "../../shared/types";

interface HeaderProps {
  modelName: string | null;
  waStatus: WhatsAppStatus;
}

const STATUS_LABELS: Record<WhatsAppStatus, string> = {
  authenticating: "Scan QR Code",
  authenticated: "Connected",
  syncing: "Syncing...",
  ready: "Ready",
  crashed: "Disconnected",
};

const STATUS_COLORS: Record<WhatsAppStatus, string> = {
  authenticating: "#f59e0b",
  authenticated: "#22c55e",
  syncing: "#3b82f6",
  ready: "#22c55e",
  crashed: "#ef4444",
};

export function Header({ modelName, waStatus }: HeaderProps) {
  return (
    <div className="header">
      <div className="header-left">
        <div className="header-avatar">W</div>
        <div>
          <div className="header-title">WhatsApp Agent</div>
          <div className="header-subtitle">
            <span
              className="status-dot"
              style={{ backgroundColor: STATUS_COLORS[waStatus] }}
            />
            {modelName ? `${modelName} · ` : ""}
            {STATUS_LABELS[waStatus]}
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create MessageList.tsx**

```tsx
import { useEffect, useRef } from "react";
import type { ChatMessage, ToolCallInfo, NewMessagePayload } from "../../shared/types";

interface MessageListProps {
  messages: ChatMessage[];
  toolCalls: Map<string, ToolCallInfo>;
  streamingText: string | null;
  notification: NewMessagePayload | null;
  onDismissNotification: () => void;
}

export function MessageList({ messages, toolCalls, streamingText, notification, onDismissNotification }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  return (
    <div className="message-list">
      {notification && (
        <div className="notification" onClick={onDismissNotification}>
          <span className="notification-sender">{notification.sender_name || "Unknown"}</span>
          <span className="notification-content">{notification.content}</span>
          <span className="notification-dismiss">✕</span>
        </div>
      )}

      {messages.map((msg) => (
        <div key={msg.id} className={`bubble ${msg.role}`}>
          <div className="bubble-content">{msg.content}</div>
          <div className="bubble-time">{new Date(msg.timestamp).toLocaleTimeString()}</div>
        </div>
      ))}

      {Array.from(toolCalls.values())
        .filter((tc) => tc.status === "running")
        .map((tc) => (
          <div key={tc.id} className="tool-badge">
            <span className="tool-spinner">⟳</span> {tc.toolName}
          </div>
        ))}

      {streamingText && (
        <div className="bubble assistant streaming">
          <div className="bubble-content">{streamingText}</div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
```

- [ ] **Step 3: Create InputBar.tsx**

```tsx
import { useState, useRef } from "react";

interface InputBarProps {
  disabled: boolean;
  onSend: (text: string) => void;
}

export function InputBar({ disabled, onSend }: InputBarProps) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSend() {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setText("");
    inputRef.current?.focus();
  }

  return (
    <div className="input-bar">
      <input
        ref={inputRef}
        className="input-field"
        placeholder={disabled ? "Waiting..." : "Message the agent..."}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
      />
      <button className="send-button" disabled={disabled || !text.trim()} onClick={handleSend}>
        ↑
      </button>
    </div>
  );
}
```

- [ ] **Step 4: Create ResizeHandle.tsx**

```tsx
import { useCallback, useRef } from "react";

export function ResizeHandle() {
  const dragging = useRef(false);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!dragging.current) return;
      const ratio = moveEvent.clientX / window.innerWidth;
      window.electronAPI.setSplitRatio(ratio);
    };

    const onMouseUp = () => {
      dragging.current = false;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  return <div className="resize-handle" onMouseDown={onMouseDown} />;
}
```

- [ ] **Step 5: Create App.tsx**

```tsx
import { useState, useEffect, useCallback } from "react";
import { Header } from "./components/Header";
import { MessageList } from "./components/MessageList";
import { InputBar } from "./components/InputBar";
import { ResizeHandle } from "./components/ResizeHandle";
import type { WhatsAppStatus, ChatMessage, ToolCallInfo, NewMessagePayload, AgentEventPayload, AgentReadyPayload, WhatsAppStatusPayload } from "../shared/types";

export function App() {
  const [modelName, setModelName] = useState<string | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsAppStatus>("authenticating");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [toolCalls, setToolCalls] = useState<Map<string, ToolCallInfo>>(new Map());
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [notification, setNotification] = useState<NewMessagePayload | null>(null);

  useEffect(() => {
    const unsubs = [
      window.electronAPI.onAgentReady((payload) => {
        const p = payload as AgentReadyPayload;
        setModelName(p.model);
      }),
      window.electronAPI.onWhatsAppStatus((payload) => {
        const p = payload as WhatsAppStatusPayload;
        setWaStatus(p.status);
      }),
      window.electronAPI.onAgentEvent((payload) => {
        const event = payload as AgentEventPayload;
        switch (event.type) {
          case "message_start":
            setIsProcessing(true);
            setStreamingText("");
            break;
          case "message_update":
            if (event.text != null) setStreamingText(event.text);
            break;
          case "message_end":
            setStreamingText(null);
            if (event.chatMessage) {
              setMessages((prev) => [...prev, event.chatMessage!]);
            }
            break;
          case "tool_start":
            if (event.toolCall) {
              setToolCalls((prev) => new Map(prev).set(event.toolCall!.id, event.toolCall!));
            }
            break;
          case "tool_end":
            if (event.toolCall) {
              setToolCalls((prev) => {
                const next = new Map(prev);
                next.delete(event.toolCall!.id);
                return next;
              });
            }
            break;
          case "agent_end":
            setIsProcessing(false);
            break;
        }
      }),
      window.electronAPI.onNewMessage((payload) => {
        setNotification(payload as NewMessagePayload);
      }),
      window.electronAPI.onAgentError((payload) => {
        const p = payload as { message: string };
        setMessages((prev) => [
          ...prev,
          { id: `error-${Date.now()}`, role: "assistant", content: `Error: ${p.message}`, timestamp: Date.now() },
        ]);
        setIsProcessing(false);
      }),
    ];

    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  const handleSend = useCallback((text: string) => {
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsProcessing(true);
    window.electronAPI.sendPrompt(text);
  }, []);

  return (
    <div className="app">
      <ResizeHandle />
      <Header modelName={modelName} waStatus={waStatus} />
      <MessageList
        messages={messages}
        toolCalls={toolCalls}
        streamingText={streamingText}
        notification={notification}
        onDismissNotification={() => setNotification(null)}
      />
      <InputBar disabled={isProcessing || waStatus !== "ready"} onSend={handleSend} />
    </div>
  );
}
```

- [ ] **Step 6: Create App.css**

```css
* { margin: 0; padding: 0; box-sizing: border-box; }

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #f8fafc;
  height: 100vh;
  overflow: hidden;
}

.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  position: relative;
}

/* Resize Handle */
.resize-handle {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  z-index: 10;
  background: transparent;
}
.resize-handle:hover { background: #3b82f6; }

/* Header */
.header {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  background: #fff;
  border-bottom: 1px solid #e2e8f0;
}
.header-left { display: flex; align-items: center; gap: 10px; }
.header-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: linear-gradient(135deg, #3b82f6, #2563eb);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  font-size: 14px;
}
.header-title { font-size: 14px; font-weight: 600; color: #1e293b; }
.header-subtitle { font-size: 11px; color: #64748b; display: flex; align-items: center; gap: 4px; }
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}

/* Message List */
.message-list {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Notification Banner */
.notification {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: #fef3c7;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
}
.notification-sender { font-weight: 600; color: #92400e; }
.notification-content { color: #78350f; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notification-dismiss { color: #92400e; font-size: 14px; }

/* Bubbles */
.bubble {
  max-width: 85%;
  padding: 10px 14px;
  border-radius: 16px;
  font-size: 13px;
  line-height: 1.5;
  word-wrap: break-word;
  white-space: pre-wrap;
}
.bubble.user {
  align-self: flex-end;
  background: #3b82f6;
  color: white;
  border-bottom-right-radius: 4px;
}
.bubble.assistant {
  align-self: flex-start;
  background: #fff;
  color: #334155;
  border: 1px solid #e2e8f0;
  border-bottom-left-radius: 4px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.04);
}
.bubble.streaming { opacity: 0.8; }
.bubble-time {
  font-size: 10px;
  color: inherit;
  opacity: 0.6;
  margin-top: 4px;
}

/* Tool Badges */
.tool-badge {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: #f0f9ff;
  color: #3b82f6;
  border-radius: 12px;
  font-size: 11px;
  font-family: "SF Mono", "Fira Code", monospace;
}
.tool-spinner { animation: spin 1s linear infinite; display: inline-block; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Input Bar */
.input-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: #f1f5f9;
  border-top: 1px solid #e2e8f0;
}
.input-field {
  flex: 1;
  padding: 10px 16px;
  border: 1px solid #d1d5db;
  border-radius: 24px;
  font-size: 13px;
  outline: none;
  background: #fff;
}
.input-field:focus { border-color: #3b82f6; }
.input-field:disabled { background: #f1f5f9; color: #94a3b8; }
.send-button {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: #3b82f6;
  color: white;
  font-size: 16px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.send-button:disabled { background: #94a3b8; cursor: default; }
.send-button:hover:not(:disabled) { background: #2563eb; }
```

- [ ] **Step 7: Commit**

```bash
git add pi-version/src/renderer/
git commit -m "feat(pi-gui): React renderer — App, Header, MessageList, InputBar, ResizeHandle"
```

---

### Task 10: Clean Up Old Files, Build, and Test

**Files:**
- Delete: `src/browser.ts`, `src/whatsapp.ts`, `src/types.ts`, `src/database.ts`, `src/tools.ts`, `src/index.ts`, `src/login.ts`

- [ ] **Step 1: Remove old source files**

```bash
cd /Users/kennethkwok/Documents/isbim/whatsapp_bot/pi-version
rm -f src/browser.ts src/whatsapp.ts src/types.ts src/database.ts src/tools.ts src/index.ts src/login.ts
```

- [ ] **Step 2: Build main process**

Run: `npx tsc`

Expected: compiles with no errors, output in `dist/main/` and `dist/shared/`.

- [ ] **Step 3: Build renderer**

Run: `npx vite build`

Expected: outputs to `dist/renderer/` with `index.html`, bundled JS and CSS.

- [ ] **Step 4: Launch and verify**

Run: `npx electron .`

Expected:
1. Electron window opens (1400x900)
2. Left side: WhatsApp Web loads, shows QR code or chat list
3. Right side: React chat panel with "WhatsApp Agent" header, status shows "Ready" after auth
4. Type a message → agent responds → tool badges appear → result in bubble
5. Drag left edge of right panel → split ratio changes

- [ ] **Step 5: Commit**

```bash
git add -A pi-version/
git commit -m "feat(pi-gui): Electron desktop GUI complete — WhatsApp + Pi Agent split screen"
```

---

## Verification Checklist

After all tasks are done, verify:

- [ ] `npm start` launches the Electron app without errors
- [ ] WhatsApp Web loads and authenticates in the BrowserView
- [ ] Agent chat panel renders with light bubble style
- [ ] Sending "列出最近的聊天" triggers `list_chats` tool and displays result
- [ ] New incoming WhatsApp messages show notification banner
- [ ] Split handle is draggable between 20%–80%
- [ ] `playwright` is no longer in `node_modules`
- [ ] No TypeScript errors from `npx tsc --noEmit`

---

Plan complete and saved to `docs/superpowers/plans/2026-06-08-electron-gui.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

Which approach?