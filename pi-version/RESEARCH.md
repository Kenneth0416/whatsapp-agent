# Pi WhatsApp Agent — Research Notes

## Architecture: Pi Tools vs MCP

Pi deliberately does NOT include MCP. Instead it uses a direct tool registration model:

```
MCP version:  Claude Code → MCP protocol (stdio) → MCP Server → whatsapp.ts → WhatsApp Web
Pi version:   Pi Agent → AgentTool.execute() → whatsapp.ts → WhatsApp Web
```

The Pi approach is simpler — no protocol layer, no serialization overhead. Tools are native
TypeScript functions with TypeBox schemas for parameter validation.

## Pi AgentTool API

```typescript
interface AgentTool<TParameters extends TSchema> {
  name: string;
  label: string;              // UI display name
  description: string;        // LLM reads this to decide when to use the tool
  parameters: TParameters;    // TypeBox schema (NOT Zod)
  execute: (
    toolCallId: string,
    params: Static<TParameters>,
    signal?: AbortSignal,
    onUpdate?: AgentToolUpdateCallback
  ) => Promise<AgentToolResult>;
  executionMode?: "sequential" | "parallel";
}
```

Key differences from MCP tools:
- `TypeBox` instead of `Zod` for schemas (Pi uses `typebox` package)
- `execute` receives an AbortSignal for cancellation
- `onUpdate` callback for streaming partial results to UI
- Return `AgentToolResult` with `content[]` + `details` + optional `terminate` hint

## Tool Result Format

```typescript
interface AgentToolResult<T> {
  content: (TextContent | ImageContent)[];  // What the LLM sees
  details: T;                                // Structured data for UI/logging
  terminate?: boolean;                       // Hint to stop the agent loop
}
```

## Agent Loop

Pi's agent loop:
1. User message → `agent.prompt(text)`
2. LLM generates response (streaming)
3. If tool calls: `beforeToolCall` hook → execute → `afterToolCall` hook
4. Check for steering messages (injected mid-run)
5. Check follow-up queue
6. Loop continues or emits `agent_end`

Control mechanisms:
- `agent.steer(msg)` — inject a message mid-execution to redirect the agent
- `agent.followUp(msg)` — queue a message for after current work completes
- `shouldStopAfterTurn` callback — custom stop condition
- `maxTurns` — hard limit on turns

## What's Implemented

- `src/tools.ts` — All 6 WhatsApp tools ported to Pi AgentTool format
- `src/index.ts` — Agent entry point with interactive prompt loop
- Shared core: `browser.ts`, `whatsapp.ts`, `database.ts`, `types.ts`

## TODO: To Make This Fully Functional

### 1. Configure LLM Provider
Pi-ai supports 30+ providers. Need to pick one and configure:

```typescript
import { anthropic } from "@earendil-works/pi-ai";

// In agent initialState:
model: anthropic("claude-sonnet-4-20250514"),
```

Or use OpenAI, Google, local models via Ollama, etc.

### 2. Provider API Key
Set environment variable or configure transport:
- `ANTHROPIC_API_KEY` for Anthropic
- `OPENAI_API_KEY` for OpenAI
- etc.

### 3. Auto-Reply to Incoming Messages
Current implementation only notifies the console. To make the agent auto-respond:

```typescript
startMessageListener(page, async (msg) => {
  db.insertMessage(msg);
  if (msg.direction === "incoming") {
    // Feed incoming message to the agent
    await agent.prompt(
      `New WhatsApp message from ${msg.sender_name}: "${msg.content}". ` +
      `Reply appropriately using the send_message tool.`
    );
  }
});
```

### 4. Conversation Memory per Contact
Pi's state is in-memory messages array. For per-contact memory:

Option A: Manage separate Agent instances per contact
Option B: Include recent history in each prompt via `transformContext`
Option C: Use `agent.state.messages` manipulation to swap context

### 5. Pi Extension (Alternative Approach)
Instead of a standalone agent, package as a Pi extension:

```typescript
// whatsapp-extension.ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function activate(api: ExtensionAPI) {
  // Register WhatsApp tools with the coding agent
  for (const tool of createWhatsAppTools(page, db)) {
    api.registerTool(tool);
  }
}
```

This would let `pi` (the coding agent CLI) use WhatsApp tools directly.

### 6. Pi Package Distribution
Bundle as an npm package for others to install:
```bash
pi install npm:whatsapp-pi-tools
```

## Comparison: MCP vs Pi Approach

| Aspect | MCP Version | Pi Version |
|--------|-------------|------------|
| Protocol overhead | stdio JSON-RPC | None (direct function call) |
| Schema system | Zod | TypeBox |
| Agent loop | External (Claude Code) | Built-in Pi agent loop |
| Model lock-in | Claude only (via MCP) | Any of 30+ providers |
| Streaming progress | Not supported | `onUpdate` callback |
| Cancellation | Not supported | AbortSignal |
| Distribution | MCP server binary | npm package / Pi extension |
| Ecosystem | Any MCP client | Pi ecosystem only |
