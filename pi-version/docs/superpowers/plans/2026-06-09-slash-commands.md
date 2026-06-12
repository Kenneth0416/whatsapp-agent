# Slash Commands Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Telegram-style slash commands to the chat input — a popup menu appears when the user types `/`, filtering as they type, with each command mapping to a pre-built prompt sent to the AI agent.

**Architecture:** A static command registry (`commands.ts`) defines all 12 commands with prompt-builder functions. A new `CommandMenu.tsx` renders the popup. `InputBar.tsx` gains slash-detection and keyboard navigation. `App.tsx` gains command parsing in `handleSend` — agent commands get their prompt built and sent via `sendPrompt()`, three client-side commands (`/help`, `/status`, `/clear`) are handled locally.

**Tech Stack:** React, TypeScript, CSS (existing patterns)

---

### Task 1: Command Registry

**Files:**
- Create: `src/renderer/commands.ts`

- [ ] **Step 1: Create the SlashCommand interface and full registry**

```ts
export interface SlashCommand {
  name: string;
  args: string;
  description: string;
  buildPrompt?: (rawArgs: string) => string;
}

export const COMMANDS: SlashCommand[] = [
  {
    name: "send",
    args: "<contact> <message>",
    description: "发送消息给联系人",
    buildPrompt(raw) {
      const i = raw.indexOf(" ");
      if (i === -1) return raw ? `Send a message to ${raw}` : "Send a message";
      return `Send a message to ${raw.slice(0, i)}: ${raw.slice(i + 1)}`;
    },
  },
  {
    name: "chats",
    args: "[limit]",
    description: "查看最近的聊天列表",
    buildPrompt(raw) {
      const n = parseInt(raw, 10);
      return n > 0 ? `List my ${n} most recent chats` : "List my recent chats";
    },
  },
  {
    name: "history",
    args: "<contact> [limit]",
    description: "查看与联系人的聊天记录",
    buildPrompt(raw) {
      const parts = raw.trim().split(/\s+/);
      const contact = parts[0];
      const limit = parseInt(parts[1], 10);
      if (!contact) return "Show me my chat history";
      return limit > 0
        ? `Show me the last ${limit} messages with ${contact}`
        : `Show me messages with ${contact}`;
    },
  },
  {
    name: "stats",
    args: "",
    description: "查看消息统计",
    buildPrompt() {
      return "Show me my message statistics";
    },
  },
  {
    name: "inbox",
    args: "[limit]",
    description: "查看最近收到的新消息",
    buildPrompt(raw) {
      const n = parseInt(raw, 10);
      return n > 0 ? `Check my last ${n} incoming messages` : "Check my recent incoming messages";
    },
  },
  {
    name: "summary",
    args: "<contact>",
    description: "总结与联系人的近期对话",
    buildPrompt(raw) {
      return raw.trim()
        ? `Summarize my recent conversation with ${raw.trim()}`
        : "Summarize a recent conversation";
    },
  },
  {
    name: "draft",
    args: "<contact> <topic>",
    description: "帮我草拟一条消息",
    buildPrompt(raw) {
      const i = raw.indexOf(" ");
      if (i === -1) return raw ? `Help me draft a message to ${raw}` : "Help me draft a message";
      return `Help me draft a message to ${raw.slice(0, i)} about: ${raw.slice(i + 1)}`;
    },
  },
  {
    name: "translate",
    args: "<text>",
    description: "翻译文本",
    buildPrompt(raw) {
      return raw.trim()
        ? `Translate the following text: ${raw.trim()}`
        : "Translate some text for me";
    },
  },
  {
    name: "broadcast",
    args: "<message>",
    description: "群发消息给多个联系人",
    buildPrompt(raw) {
      return raw.trim()
        ? `I want to broadcast this message to multiple contacts: ${raw.trim()}`
        : "I want to broadcast a message to multiple contacts";
    },
  },
  {
    name: "help",
    args: "",
    description: "显示所有可用指令",
  },
  {
    name: "status",
    args: "",
    description: "查看 WhatsApp 连接状态",
  },
  {
    name: "clear",
    args: "",
    description: "清空当前对话",
  },
];

export function filterCommands(query: string): SlashCommand[] {
  const q = query.toLowerCase();
  if (!q) return COMMANDS;
  return COMMANDS.filter((c) => c.name.startsWith(q));
}

export function parseCommandInput(input: string): { command: SlashCommand; rawArgs: string } | null {
  if (!input.startsWith("/")) return null;
  const spaceIndex = input.indexOf(" ");
  const name = spaceIndex === -1 ? input.slice(1) : input.slice(1, spaceIndex);
  const rawArgs = spaceIndex === -1 ? "" : input.slice(spaceIndex + 1);
  const command = COMMANDS.find((c) => c.name === name);
  if (!command) return null;
  return { command, rawArgs };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/renderer/commands.ts
git commit -m "feat(slash-commands): add command registry with 12 commands"
```

---

### Task 2: Test Command Registry

**Files:**
- Create: `tests/commands.test.mjs`

- [ ] **Step 1: Write tests for buildPrompt and parsing**

Uses the same VM-based transpile pattern as `tests/agent-events.test.mjs`:

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = fs.readFileSync("src/renderer/commands.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

const module = { exports: {} };
vm.runInNewContext(outputText, { module, exports: module.exports, require });

const { COMMANDS, filterCommands, parseCommandInput } = module.exports;

// Registry has 12 commands
assert.equal(COMMANDS.length, 12);

// filterCommands
assert.equal(filterCommands("").length, 12);
assert.equal(filterCommands("se").length, 1);
assert.equal(filterCommands("se")[0].name, "send");
assert.equal(filterCommands("st").length, 2); // stats, status
assert.equal(filterCommands("xyz").length, 0);

// parseCommandInput
assert.equal(parseCommandInput("hello"), null);
assert.equal(parseCommandInput("/nonexistent"), null);

const send = parseCommandInput("/send Kenny hello there");
assert.equal(send.command.name, "send");
assert.equal(send.rawArgs, "Kenny hello there");

const stats = parseCommandInput("/stats");
assert.equal(stats.command.name, "stats");
assert.equal(stats.rawArgs, "");

// buildPrompt — send
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt("Kenny hello there"),
  "Send a message to Kenny: hello there",
);
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt("Kenny"),
  "Send a message to Kenny",
);
assert.equal(
  COMMANDS.find((c) => c.name === "send").buildPrompt(""),
  "Send a message",
);

// buildPrompt — chats
assert.equal(
  COMMANDS.find((c) => c.name === "chats").buildPrompt("10"),
  "List my 10 most recent chats",
);
assert.equal(
  COMMANDS.find((c) => c.name === "chats").buildPrompt(""),
  "List my recent chats",
);

// buildPrompt — history
assert.equal(
  COMMANDS.find((c) => c.name === "history").buildPrompt("John 50"),
  "Show me the last 50 messages with John",
);
assert.equal(
  COMMANDS.find((c) => c.name === "history").buildPrompt("John"),
  "Show me messages with John",
);

// buildPrompt — summary
assert.equal(
  COMMANDS.find((c) => c.name === "summary").buildPrompt("Alice"),
  "Summarize my recent conversation with Alice",
);

// buildPrompt — draft
assert.equal(
  COMMANDS.find((c) => c.name === "draft").buildPrompt("Bob meeting tomorrow"),
  "Help me draft a message to Bob about: meeting tomorrow",
);

// buildPrompt — translate
assert.equal(
  COMMANDS.find((c) => c.name === "translate").buildPrompt("你好世界"),
  "Translate the following text: 你好世界",
);

// Client-side commands have no buildPrompt
assert.equal(COMMANDS.find((c) => c.name === "help").buildPrompt, undefined);
assert.equal(COMMANDS.find((c) => c.name === "status").buildPrompt, undefined);
assert.equal(COMMANDS.find((c) => c.name === "clear").buildPrompt, undefined);

console.log("All command tests passed.");
```

- [ ] **Step 2: Run the tests**

```bash
cd pi-version && node tests/commands.test.mjs
```

Expected: `All command tests passed.`

- [ ] **Step 3: Commit**

```bash
git add tests/commands.test.mjs
git commit -m "test(slash-commands): add command registry tests"
```

---

### Task 3: CommandMenu Component

**Files:**
- Create: `src/renderer/components/CommandMenu.tsx`

- [ ] **Step 1: Create the popup component**

```tsx
import type { SlashCommand } from "../commands";

interface CommandMenuProps {
  commands: SlashCommand[];
  selectedIndex: number;
  onSelect: (cmd: SlashCommand) => void;
}

export function CommandMenu({ commands, selectedIndex, onSelect }: CommandMenuProps) {
  if (commands.length === 0) return null;

  return (
    <div className="command-menu">
      {commands.map((cmd, i) => (
        <div
          key={cmd.name}
          className={`command-menu-item${i === selectedIndex ? " selected" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(cmd);
          }}
        >
          <span className="command-menu-name">/{cmd.name}</span>
          {cmd.args && <span className="command-menu-args">{cmd.args}</span>}
          <span className="command-menu-sep">&mdash;</span>
          <span className="command-menu-desc">{cmd.description}</span>
        </div>
      ))}
    </div>
  );
}
```

Note: use `onMouseDown` with `preventDefault` so the input doesn't lose focus on click.

- [ ] **Step 2: Commit**

```bash
git add src/renderer/components/CommandMenu.tsx
git commit -m "feat(slash-commands): add CommandMenu popup component"
```

---

### Task 4: CommandMenu Styles

**Files:**
- Modify: `src/renderer/App.css`

- [ ] **Step 1: Add styles at the end of `App.css`**

Append after the last rule (after `.send-confirm-submit:disabled`):

```css
/* ===== Command Menu ===== */
.command-menu {
  position: absolute;
  bottom: 100%;
  left: 16px;
  right: 16px;
  max-height: 320px;
  overflow-y: auto;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.08);
  padding: 4px;
  z-index: 60;
}
.command-menu-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
}
.command-menu-item:hover,
.command-menu-item.selected {
  background: #f1f5f9;
}
.command-menu-name {
  font-weight: 600;
  color: #3b82f6;
  font-family: "SF Mono", "Fira Code", monospace;
  flex-shrink: 0;
}
.command-menu-args {
  color: #94a3b8;
  font-family: "SF Mono", "Fira Code", monospace;
  font-size: 12px;
  flex-shrink: 0;
}
.command-menu-sep {
  color: #cbd5e1;
  flex-shrink: 0;
}
.command-menu-desc {
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

- [ ] **Step 2: Make `input-bar-wrapper` position relative so the menu anchors above it**

Find this rule in `App.css`:

```css
.input-bar-wrapper {
  background: #f1f5f9;
  border-top: 1px solid #e2e8f0;
}
```

Change to:

```css
.input-bar-wrapper {
  position: relative;
  background: #f1f5f9;
  border-top: 1px solid #e2e8f0;
}
```

- [ ] **Step 3: Commit**

```bash
git add src/renderer/App.css
git commit -m "feat(slash-commands): add CommandMenu styles"
```

---

### Task 5: InputBar Integration

**Files:**
- Modify: `src/renderer/components/InputBar.tsx`

- [ ] **Step 1: Add slash-detection state and import CommandMenu**

Replace the entire `InputBar.tsx` with:

```tsx
import { useState, useRef } from "react";
import type { Attachment } from "../../shared/types";
import type { SlashCommand } from "../commands";
import { filterCommands } from "../commands";
import { CommandMenu } from "./CommandMenu";

interface InputBarProps {
  disabled: boolean;
  attachments: Attachment[];
  onSend: (text: string, attachments?: Attachment[]) => void;
  onAddFiles: (files: FileList) => void;
  onRemoveAttachment: (index: number) => void;
}

const ACCEPTED = "image/png,image/jpeg,image/gif,image/webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv,application/zip,video/mp4,video/quicktime,audio/mpeg,audio/ogg";

export function InputBar({ disabled, attachments, onSend, onAddFiles, onRemoveAttachment }: InputBarProps) {
  const [text, setText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const slashQuery = menuOpen && text.startsWith("/") ? text.slice(1).split(" ")[0] : "";
  const filtered = menuOpen ? filterCommands(slashQuery) : [];

  function handleSend() {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled) return;
    setMenuOpen(false);
    onSend(trimmed || "(image)", attachments.length > 0 ? attachments : undefined);
    setText("");
    inputRef.current?.focus();
  }

  function handleChange(value: string) {
    setText(value);
    if (value === "/" || (value.startsWith("/") && !value.includes(" "))) {
      setMenuOpen(true);
      setSelectedIndex(0);
    } else if (!value.startsWith("/")) {
      setMenuOpen(false);
    }
  }

  function selectCommand(cmd: SlashCommand) {
    setText(`/${cmd.name} `);
    setMenuOpen(false);
    inputRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (menuOpen && filtered.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !text.includes(" "))) {
        e.preventDefault();
        selectCommand(filtered[selectedIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const hasContent = text.trim() || attachments.length > 0;

  return (
    <div className="input-bar-wrapper">
      {menuOpen && filtered.length > 0 && (
        <CommandMenu commands={filtered} selectedIndex={selectedIndex} onSelect={selectCommand} />
      )}
      {attachments.length > 0 && (
        <div className="attachment-preview-row">
          {attachments.map((att, i) => (
            <div key={i} className="attachment-preview">
              {att.mimeType.startsWith("image/") ? (
                <img src={att.previewUrl || (att.data ? `data:${att.mimeType};base64,${att.data}` : "")} alt={att.name} />
              ) : (
                <div className="attachment-file-icon">
                  <span className="attachment-file-ext">{att.name.split(".").pop()?.toUpperCase() || "FILE"}</span>
                </div>
              )}
              <button className="attachment-remove" onClick={() => onRemoveAttachment(i)}>✕</button>
            </div>
          ))}
        </div>
      )}
      <div className="input-bar">
        <button
          className="attach-button"
          disabled={disabled}
          onClick={() => fileRef.current?.click()}
          title="Attach image"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
          </svg>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED}
          multiple
          style={{ display: "none" }}
          onChange={(e) => { if (e.target.files) onAddFiles(e.target.files); e.target.value = ""; }}
        />
        <input
          ref={inputRef}
          className="input-field"
          placeholder={disabled ? "Waiting..." : "Message the agent..."}
          value={text}
          disabled={disabled}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button className="send-button" disabled={disabled || !hasContent} onClick={handleSend}>
          ↑
        </button>
      </div>
    </div>
  );
}
```

Key behaviors:
- Menu opens when input is `/` or `/` + no space (still filtering)
- Menu closes when input doesn't start with `/` or has a space (user is typing args)
- **Enter** when menu is open and no space yet → select command. **Enter** when typing args → send.
- **Tab** selects the highlighted command at any time while menu is open.
- **Esc** dismisses the menu.
- **Up/Down** navigate the list with wraparound.

- [ ] **Step 2: Commit**

```bash
git add src/renderer/components/InputBar.tsx src/renderer/components/CommandMenu.tsx
git commit -m "feat(slash-commands): integrate CommandMenu into InputBar"
```

---

### Task 6: App.tsx Command Handling

**Files:**
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Import parseCommandInput and COMMANDS**

Add at the top of `App.tsx`, after the existing imports:

```ts
import { parseCommandInput, COMMANDS } from "./commands";
```

- [ ] **Step 2: Add a helper to build the `/help` message text**

Add this function inside `App.tsx`, before `export function App()`:

```ts
function buildHelpText(): string {
  return "Available commands:\n" + COMMANDS.map((c) =>
    `  /${c.name}${c.args ? " " + c.args : ""}  —  ${c.description}`
  ).join("\n");
}
```

- [ ] **Step 3: Modify handleSend to detect and route slash commands**

In the `handleSend` callback, add command detection at the top — right after `const title = ...` and before the session creation block. The full replacement for `handleSend`:

```ts
const handleSend = useCallback(async (text: string, atts?: Attachment[]) => {
  // --- Slash command handling ---
  const parsed = parseCommandInput(text);
  if (parsed) {
    const { command, rawArgs } = parsed;

    // Client-side: /help
    if (command.name === "help") {
      setAgentUi((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          { id: `sys-${Date.now()}`, role: "assistant", content: buildHelpText(), timestamp: Date.now() },
        ],
      }));
      return;
    }

    // Client-side: /status
    if (command.name === "status") {
      const label = waStatus === "ready" ? "WhatsApp is connected and ready."
        : waStatus === "authenticating" ? "WhatsApp is authenticating..."
        : waStatus === "qr" ? "Waiting for QR code scan..."
        : `WhatsApp status: ${waStatus}`;
      setAgentUi((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          { id: `sys-${Date.now()}`, role: "assistant", content: label, timestamp: Date.now() },
        ],
      }));
      return;
    }

    // Client-side: /clear
    if (command.name === "clear") {
      await handleNewChat();
      return;
    }

    // Agent command — build the prompt but display the raw /command in the bubble
    if (command.buildPrompt) {
      const prompt = command.buildPrompt(rawArgs);
      // Fall through to the normal send flow, but with the built prompt
      // Display text = original slash input, agent text = expanded prompt
      let sessionId = activeSessionRef.current;
      const title = text.length > 30 ? text.slice(0, 30) + "..." : text;

      if (!sessionId) {
        const id = generateId();
        const session = await window.electronAPI.createSession(id, title);
        setSessions((prev) => [session, ...prev]);
        setActiveSessionId(id);
        sessionId = id;
      }

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`, role: "user", content: text, timestamp: Date.now(), attachments: atts,
      };
      await window.electronAPI.saveMessage({ ...userMsg, session_id: sessionId, kind: "text", attachments: undefined });

      const sid = sessionId;
      setSessions((prev) => {
        const current = prev.find((s) => s.id === sid);
        if (current && current.title === "New Chat") {
          window.electronAPI.renameSession(sid, title);
          return prev
            .map((s) => s.id === sid ? { ...s, title, updated_at: Date.now() } : s)
            .sort((a, b) => b.updated_at - a.updated_at);
        }
        return prev
          .map((s) => s.id === sid ? { ...s, updated_at: Date.now() } : s)
          .sort((a, b) => b.updated_at - a.updated_at);
      });

      setAgentUi((prev) => appendUserMessage(prev, text, undefined, atts));
      setAttachments([]);
      const ipcAtts = atts?.map(({ filePath, mimeType, name }) => ({ filePath, mimeType, name }));
      window.electronAPI.sendPrompt(prompt, ipcAtts);
      return;
    }
  }

  // --- Normal message flow (unchanged) ---
  let sessionId = activeSessionRef.current;
  const title = text.length > 30 ? text.slice(0, 30) + "..." : text;

  if (!sessionId) {
    const id = generateId();
    const session = await window.electronAPI.createSession(id, title);
    setSessions((prev) => [session, ...prev]);
    setActiveSessionId(id);
    sessionId = id;
  }

  const userMsg: ChatMessage = {
    id: `user-${Date.now()}`, role: "user", content: text, timestamp: Date.now(), attachments: atts,
  };
  await window.electronAPI.saveMessage({ ...userMsg, session_id: sessionId, kind: "text", attachments: undefined });

  const sid = sessionId;
  setSessions((prev) => {
    const current = prev.find((s) => s.id === sid);
    if (current && current.title === "New Chat") {
      window.electronAPI.renameSession(sid, title);
      return prev
        .map((s) => s.id === sid ? { ...s, title, updated_at: Date.now() } : s)
        .sort((a, b) => b.updated_at - a.updated_at);
    }
    return prev
      .map((s) => s.id === sid ? { ...s, updated_at: Date.now() } : s)
      .sort((a, b) => b.updated_at - a.updated_at);
  });

  setAgentUi((prev) => appendUserMessage(prev, text, undefined, atts));
  setAttachments([]);
  const ipcAtts = atts?.map(({ filePath, mimeType, name }) => ({ filePath, mimeType, name }));
  window.electronAPI.sendPrompt(text, ipcAtts);
}, [waStatus]);
```

Key differences from the original:
- Slash commands detected first via `parseCommandInput(text)`
- Client-side `/help`, `/status`, `/clear` inject a system message or create new chat
- Agent commands: bubble shows raw `/send Kenny hi`, but `sendPrompt()` receives `"Send a message to Kenny: hi"`
- `waStatus` added to `useCallback` dependency array since `/status` reads it

- [ ] **Step 4: Commit**

```bash
git add src/renderer/App.tsx
git commit -m "feat(slash-commands): route slash commands in handleSend"
```

---

### Task 7: Verify

- [ ] **Step 1: Run the command registry tests**

```bash
cd pi-version && node tests/commands.test.mjs
```

Expected: `All command tests passed.`

- [ ] **Step 2: Build the Electron app and verify no TypeScript errors**

```bash
cd pi-version && npm run build
```

Expected: clean build with no errors.

- [ ] **Step 3: Launch the app and manually test**

```bash
cd pi-version && npm start
```

Test checklist:
1. Type `/` in an empty input — menu appears with all 12 commands
2. Type `/se` — menu filters to show `/send` only
3. Press Down/Up — selection moves
4. Press Tab — command is inserted with trailing space
5. Type `/send Kenny 你好` and press Enter — bubble shows `/send Kenny 你好`, agent receives expanded prompt
6. Type `/stats` and press Enter — agent shows statistics
7. Type `/help` — system message lists all commands
8. Type `/status` — system message shows WhatsApp status
9. Type `/clear` — new chat created
10. Press Esc while menu is open — menu dismisses
11. Type a normal message (no `/`) — sends normally as before

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "feat(slash-commands): complete slash command system with popup menu"
```
