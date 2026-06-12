# Slash Commands Design

Telegram-style slash command system for the chat input. When the user types `/` a popup menu appears with available commands, each mapping to a pre-built prompt sent to the AI agent.

## Commands

All commands (except 3 client-side ones) are **agent prompt shortcuts** — they interpolate arguments into a natural language template and send it to the agent. The agent doesn't know slash commands exist.

### WhatsApp Operations

| Command | Args | Description | Prompt Template |
|---------|------|-------------|-----------------|
| `/send` | `<contact> <message>` | 发送消息给联系人 | `Send a message to {contact}: {message}` |
| `/chats` | `[limit]` | 查看最近的聊天列表 | `List my recent chats` / `List my {limit} most recent chats` |
| `/history` | `<contact> [limit]` | 查看与联系人的聊天记录 | `Show me the last {limit} messages with {contact}` / `Show me messages with {contact}` |
| `/stats` | — | 查看消息统计 | `Show me my message statistics` |
| `/inbox` | `[limit]` | 查看最近收到的新消息 | `Check my recent incoming messages` / `Check my last {limit} incoming messages` |

### Smart Shortcuts

| Command | Args | Description | Prompt Template |
|---------|------|-------------|-----------------|
| `/summary` | `<contact>` | 总结与联系人的近期对话 | `Summarize my recent conversation with {contact}` |
| `/draft` | `<contact> <topic>` | 帮我草拟一条消息 | `Help me draft a message to {contact} about: {topic}` |
| `/translate` | `<text>` | 翻译文本 | `Translate the following text: {text}` |
| `/broadcast` | `<message>` | 群发消息给多个联系人 | `I want to broadcast this message to multiple contacts: {message}` |

### Client-Side (no agent)

| Command | Args | Description | Behavior |
|---------|------|-------------|----------|
| `/help` | — | 显示所有可用指令 | Insert a system message listing all commands |
| `/status` | — | 查看 WhatsApp 连接状态 | Insert a system message showing current `waStatus` |
| `/clear` | — | 清空当前对话 | Clear current session messages, same as creating a new session |

## Popup Menu UX

### Trigger
User types `/` as the first character in an empty input box.

### Menu Layout
- Appears **above** the input bar
- Each row: `/command <args hint>  —  中文描述`
- Shows all 12 commands when filter is empty

### Filtering
- Real-time filter as user types (e.g. `/se` → `/send`)
- Matches command name only, not description
- `/` alone shows all commands

### Keyboard Navigation
- **Up/Down** — navigate the list
- **Enter/Tab** — select highlighted command
- **Esc** — dismiss menu
- **Backspace** past `/` — dismiss menu

### After Selection
- Command name inserted into input with trailing space (e.g. `/send `)
- Placeholder hint shown in grey after cursor (e.g. `<contact> <message>`)
- User types arguments, then presses Enter to send

### Message Display
- User's chat bubble shows the raw input (e.g. `/send Kenny 你好`), not the expanded prompt
- The expanded prompt is what gets sent to the agent internally

## Architecture

### New File: `src/renderer/commands.ts`

Command registry — static array of command definitions:

```ts
interface SlashCommand {
  name: string
  args: string
  description: string
  buildPrompt?: (rawArgs: string) => string
}
```

- `buildPrompt` present → agent prompt command (parse args, interpolate, send to agent)
- `buildPrompt` absent → client-side command (handled in App.tsx directly)

### Argument Parsing

For commands with arguments, parsing strategy by command:

- **`/send <contact> <message>`** — first word is contact, rest is message
- **`/history <contact> [limit]`** — first word is contact, optional second word is number (limit)
- **`/chats [limit]`** — optional single number argument
- **`/inbox [limit]`** — optional single number argument
- **`/summary <contact>`** — entire args string is contact
- **`/draft <contact> <topic>`** — first word is contact, rest is topic
- **`/translate <text>`** — entire args string is text
- **`/broadcast <message>`** — entire args string is message

If required arguments are missing, the prompt template falls back to a generic version that lets the agent ask follow-up questions.

### Component Changes

**`InputBar.tsx`**
- Detect `/` at input position 0 → show CommandMenu
- Track popup state: `showMenu`, `filterText`, `selectedIndex`
- Forward keyboard events (Up/Down/Enter/Esc) to menu when visible
- On command select: insert command text, show placeholder hint
- On send: if input starts with `/`, delegate to command parsing instead of raw send

**New `CommandMenu.tsx`**
- Props: `commands: SlashCommand[]`, `selectedIndex: number`, `onSelect: (cmd) => void`
- Renders a positioned popup above InputBar
- Each row shows: command name (bold) + args hint (grey) + dash + description
- Highlighted row follows `selectedIndex`
- Click on row triggers `onSelect`

**`App.tsx`**
- Modify `handleSend` to detect `/` prefix
- Parse command and args from input
- If agent command: call `buildPrompt(args)`, send result via `sendPrompt()`
- If client-side: handle `/help` (inject system message), `/status` (inject status message), `/clear` (reset session)
- User message bubble always shows the original raw input

### No Backend Changes

The main process and agent runtime are untouched. The agent receives natural language prompts — the slash command layer is entirely in the renderer.
