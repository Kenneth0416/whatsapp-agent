# WhatsApp Pi Agent — Electron Desktop GUI Design Spec

## Overview

Build a desktop GUI for the WhatsApp Pi Agent using Electron. The app displays a split-screen layout: WhatsApp Web on the left (via Electron BrowserView), and an Agent chat panel on the right (React, light chat bubble style). Replaces Playwright with Electron's native Chromium — single browser instance, single window.

## Architecture

```
┌─ Electron Main Process ──────────────────────────────────┐
│                                                           │
│  BrowserWindow (main window, standard OS titlebar)       │
│  ┌──────────────────────┬──┬─────────────────────┐       │
│  │                      │  │                     │       │
│  │  BrowserView         │拖│  Renderer (React)   │       │
│  │  WhatsApp Web        │動│  Agent Chat Panel   │       │
│  │                      │條│  Light Bubble Style │       │
│  │  wa-js injected via  │  │                     │       │
│  │  executeJavaScript() │  │                     │       │
│  │                      │  │                     │       │
│  └──────────────────────┴──┴─────────────────────┘       │
│                                                           │
│  IPC Bridge: main ↔ renderer                             │
└───────────────────────────────────────────────────────────┘
```

### Process Model

- **Main process**: Electron app lifecycle, BrowserView management, Pi Agent runtime (agent-core + pi-ai), WhatsApp control (wa-js injection, message listener), SQLite database
- **Renderer process**: React chat UI, receives agent events via IPC, sends user input via IPC
- **BrowserView**: Isolated webContents loading WhatsApp Web, wa-js injected after page load

### Why Not Playwright

Playwright launches a separate Chromium process (~300MB RAM). Electron already embeds Chromium. By using Electron's BrowserView to load WhatsApp Web, we get a single Chromium instance serving both WhatsApp and the Agent UI. This halves memory usage and eliminates inter-process coordination between two browsers.

## Modules

### 1. Main Process Entry (`src/main/main.ts`)

Responsibilities:
- Electron app lifecycle (`app.whenReady()`, window creation, quit handling)
- Create BrowserWindow (main window) with initial size 1400x900
- Create BrowserView for WhatsApp Web, attach to left side of window
- Load React renderer in main window's webContents (right side)
- Initialize Pi Agent (agent-core + pi-ai with MiMo-V2.5)
- Initialize SQLite database
- Set up IPC handlers for renderer ↔ main communication
- Handle window resize — recalculate BrowserView and renderer bounds

Key behavior:
- On startup: create window → attach BrowserView → navigate to WhatsApp Web → inject wa-js → check auth
- If not authenticated: BrowserView shows WhatsApp QR code, renderer shows "Scan QR code" state
- Once authenticated: sync recent messages, start message listener, enable chat input

### 2. WhatsApp Bridge (`src/main/whatsapp-bridge.ts`)

Replaces the current `browser.ts` + `whatsapp.ts` (Playwright-based) with Electron equivalents.

API mapping:
| Playwright | Electron Equivalent |
|---|---|
| `page.evaluate(fn)` | `browserView.webContents.executeJavaScript(code)` |
| `page.exposeFunction(name, fn)` | IPC via `webContents.on('ipc-message')` + preload script |
| `page.addScriptTag({path})` | `webContents.executeJavaScript()` with file contents |
| `page.waitForFunction(fn)` | Poll via `executeJavaScript()` with retry |
| `page.goto(url)` | `webContents.loadURL(url)` |
| `page.on('crash')` | `webContents.on('crashed')` |

Key differences:
- `executeJavaScript()` takes a string of JS code, not a function reference. All `page.evaluate()` calls need to be converted to string-based evaluation.
- `page.exposeFunction()` has no direct equivalent. Use a preload script that exposes an IPC bridge, then listen for messages in the main process. The wa-js `WPP.on('chat.new_message')` callback will post messages via this IPC bridge instead of calling an exposed function.

Functions to port:
- `injectWaJs(webContents)` — read wa-js file, executeJavaScript to inject
- `waitForAuth(webContents)` — poll `WPP.conn.isAuthenticated()` via executeJavaScript
- `startMessageListener(webContents, callback)` — inject listener script + IPC bridge
- `sendMessage(webContents, chatId, text)` — executeJavaScript WPP.chat.sendTextMessage
- `listChats(webContents)` — executeJavaScript WPP.chat.list
- `getRecentMessages(webContents, chatId, count)` — executeJavaScript WPP.chat.getMessages
- `findContact(webContents, query)` — executeJavaScript WPP.contact.list + filter
- `logout(webContents)` — executeJavaScript WPP.conn.logout

### 3. Agent Runtime (`src/main/agent-runtime.ts`)

Wraps pi-agent-core Agent, bridges to renderer via IPC.

Responsibilities:
- Create Agent instance with MiMo-V2.5 model, system prompt, and WhatsApp tools
- Subscribe to agent events, forward to renderer via IPC:
  - `message_start` / `message_end` → renderer updates chat bubbles
  - `tool_execution_start` / `tool_execution_end` → renderer shows tool badges
  - `agent_end` → renderer re-enables input
- Handle `agent:prompt` IPC from renderer → call `agent.prompt(text)`
- Handle `agent:abort` IPC from renderer → abort current run

### 4. IPC Protocol (`src/shared/ipc-channels.ts`)

Defined channel names and payload types shared between main and renderer.

Renderer → Main:
- `agent:prompt` — `{ text: string }` — user sends a message to the agent
- `agent:abort` — `{}` — user cancels current agent run
- `resize:set-split` — `{ ratio: number }` — user drags the split handle

Main → Renderer:
- `agent:event` — `AgentEvent` — agent lifecycle events (message_start, message_end, tool_execution_start, etc.)
- `agent:ready` — `{ model: string }` — agent initialized
- `agent:error` — `{ message: string }` — agent error
- `whatsapp:status` — `{ status: 'authenticating' | 'authenticated' | 'syncing' | 'ready' | 'crashed' }` — WhatsApp connection state
- `whatsapp:new-message` — `{ sender_name, content, chat_id, timestamp }` — new incoming WhatsApp message notification

### 5. React Renderer (`src/renderer/`)

Single-page React app loaded in the right portion of the main window.

Component tree:
```
App
├── Header (model name, WhatsApp status indicator, settings gear)
├── MessageList (scrollable)
│   ├── UserBubble (right-aligned, blue background)
│   ├── AssistantBubble (left-aligned, white background with border)
│   ├── ToolCallBadge (inline, compact, shows tool name + status)
│   └── NotificationBanner (new WhatsApp message alert, dismissible)
├── InputBar (text input + send button)
└── ResizeHandle (invisible 4px strip on left edge, cursor: col-resize)
```

Visual style — Light Chat Bubbles:
- Background: `#f8fafc`
- User bubbles: `#3b82f6` background, white text, rounded with tail bottom-right
- Assistant bubbles: `#ffffff` background, `#334155` text, subtle border `#e2e8f0`, shadow
- Tool call badges: inline monospace, `#f0f9ff` background, `#3b82f6` text
- Input bar: white background, rounded pill input, blue send button
- Header: white background, bottom border, model name + green status dot
- New message notification: top banner, amber/yellow, shows sender + preview, click to dismiss

Streaming: assistant messages render incrementally as `message_update` events arrive.

### 6. Preload Scripts

Two separate preload scripts:

**`src/main/preload-whatsapp.ts`** — for the BrowserView (WhatsApp Web):
- Expose `__waMessageBridge(data)` via `contextBridge` that sends IPC to main process
- The injected wa-js listener calls this bridge instead of `window.__onWaMessage`
- This preload runs in the BrowserView's isolated context, not the renderer

**`src/main/preload-renderer.ts`** — for the main window renderer (React):
- Expose `electronAPI` via `contextBridge` with typed methods: `sendPrompt(text)`, `abortAgent()`, `setSplitRatio(ratio)`, `onAgentEvent(callback)`, `onWhatsAppStatus(callback)`, `onNewMessage(callback)`
- React components call these instead of using `ipcRenderer` directly

### 7. Build & Package

- **Vite** for React renderer bundling
- **electron-builder** for packaging (.dmg for macOS)
- Build script: `npm run build` → tsc (main) + vite (renderer) → electron-builder

## Data Flow

### User sends a message to agent:
```
Renderer (React) → IPC 'agent:prompt' → Main Process → agent.prompt(text)
→ agent loop runs → tool calls → whatsapp-bridge → executeJavaScript on BrowserView
→ agent events → IPC 'agent:event' → Renderer updates UI
```

### New WhatsApp message arrives:
```
BrowserView (wa-js listener) → preload IPC bridge → Main Process
→ db.insertMessage() → IPC 'whatsapp:new-message' → Renderer shows notification banner
```

### User resizes split:
```
Renderer (drag handle) → IPC 'resize:set-split' → Main Process
→ recalculate BrowserView bounds + renderer bounds → apply
```

## Session Persistence

- WhatsApp session: Electron's BrowserView uses a persistent partition (`persist:whatsapp`) storing cookies/localStorage in the app's userData directory. Replaces Playwright's `.wa-session` directory.
- Message database: SQLite at `data/messages.db` (unchanged)
- Split ratio: store in `electron-store` or simple JSON file, restore on launch

## Migration from Current Pi Version

Files to keep (unchanged):
- `types.ts` — message/chat/contact types
- `database.ts` — SQLite operations
- `tools.ts` — Pi AgentTool definitions (change `Page` parameter to `WhatsAppBridge` interface that wraps Electron webContents calls)

Files to rewrite:
- `browser.ts` → `whatsapp-bridge.ts` (Playwright → Electron)
- `whatsapp.ts` → merged into `whatsapp-bridge.ts`
- `index.ts` → `main.ts` (Electron app entry)

Files to add:
- `src/main/main.ts` — Electron entry
- `src/main/whatsapp-bridge.ts` — WhatsApp control via Electron
- `src/main/agent-runtime.ts` — Pi agent wrapper with IPC
- `src/main/preload.ts` — BrowserView preload
- `src/shared/ipc-channels.ts` — IPC type definitions
- `src/renderer/App.tsx` — React root
- `src/renderer/components/` — MessageList, UserBubble, AssistantBubble, ToolCallBadge, NotificationBanner, InputBar, Header, ResizeHandle
- `src/renderer/index.html` — renderer entry HTML
- `vite.config.ts` — Vite config for renderer
- `electron-builder.yml` — packaging config

Dependencies to add:
- `electron` (dev)
- `react`, `react-dom`
- `@vitejs/plugin-react`
- `electron-builder` (dev)
- `vite` (dev)

Dependencies to remove:
- `playwright`
