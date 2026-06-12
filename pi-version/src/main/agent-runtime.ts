import { Agent } from "@earendil-works/pi-agent-core";
import { getModel } from "@earendil-works/pi-ai";
import type { BrowserWindow } from "electron";
import type { WhatsAppBridge } from "./whatsapp-bridge.js";
import { Database } from "./database.js";
import { createWhatsAppTools } from "./tools.js";
import type { ImageContent, Message as LlmMessage, Model } from "@earendil-works/pi-ai";
import type { AgentEventPayload, ToolPermission, Attachment, SendConfirmRequest, SendConfirmResponse, StoredChatMessage } from "../shared/types.js";
import { readFileSync } from "fs";

const SYSTEM_PROMPT = `You are a WhatsApp assistant. You help the user manage their WhatsApp conversations.

You have tools to:
- Send messages to contacts (send_message)
- List recent chats (list_chats)
- View conversation history with a contact (get_history)
- Check for new incoming messages (get_new_messages)
- View message statistics (get_stats)

When the user asks you to do something WhatsApp-related, use the appropriate tool.
When you receive new messages, summarize them for the user.
Be concise and helpful. Respond in the same language the user uses.

IMPORTANT - Active chat context:
When the user's message begins with [当前聊天: ...], it indicates which chat the user is currently viewing in WhatsApp. If the user gives a vague instruction without specifying a contact (e.g. "summarize the conversation", "help me reply", "translate the last message", "what did they say"), use the contact/group from [当前聊天] as the target. Do NOT ask for clarification when the active chat context makes the intent clear. If the user explicitly names a different contact, use that instead.`;

export class AgentRuntime {
  private agent: Agent;
  private win: BrowserWindow;
  private bridge: WhatsAppBridge;
  private db: Database;
  private allTools: ReturnType<typeof createWhatsAppTools>;
  private pendingAttachments: Attachment[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly model: Model<any>;
  /** Session whose transcript currently backs the agent's LLM context. */
  private activeSessionId: string | null = null;
  readonly modelName: string;

  constructor(win: BrowserWindow, bridge: WhatsAppBridge, db: Database, confirmSend: (req: SendConfirmRequest) => Promise<SendConfirmResponse>) {
    this.win = win;
    this.bridge = bridge;
    this.db = db;

    const model = getModel("xiaomi", "mimo-v2.5");
    this.model = model;
    this.modelName = model.name;
    this.allTools = createWhatsAppTools(bridge, db, () => this.pendingAttachments, confirmSend);

    const disabledTools = db.getDisabledTools();
    const enabledTools = this.allTools.filter((t) => !disabledTools.includes(t.name));

    // Rehydrate the agent's context from the last-used session so that, after
    // an app restart, the conversation the UI restores is also the one the LLM
    // remembers. This mirrors the renderer's getLastSessionId() choice (same
    // query), so the two stay in sync without an extra round-trip.
    const lastId = db.getLastSessionId();
    this.activeSessionId = lastId ?? null;
    const initialMessages = lastId ? this.toAgentMessages(db.getSessionMessages(lastId)) : [];

    this.agent = new Agent({
      initialState: {
        systemPrompt: SYSTEM_PROMPT,
        model,
        tools: enabledTools,
        messages: initialMessages,
      },
    });

    this.subscribeToEvents();
  }

  /**
   * Point the agent's LLM context at a different session (or clear it for a
   * fresh chat). Called whenever the renderer loads / switches / creates a
   * session, so switching the visible transcript also switches what the model
   * remembers — without this, a single shared Agent would leak one session's
   * context into the next.
   */
  setActiveSession(sessionId: string | null): void {
    this.agent.reset();
    this.activeSessionId = sessionId;
    if (sessionId) {
      this.agent.state.messages = this.toAgentMessages(this.db.getSessionMessages(sessionId));
    }
  }

  /**
   * Map persisted chat rows into LLM messages. UI-only tool bubbles
   * (kind === "tool") and empty rows are dropped — they are rendering
   * artifacts, not real tool-call/tool-result pairs, and replaying them as
   * text would only pollute the model context.
   */
  private toAgentMessages(stored: StoredChatMessage[]): LlmMessage[] {
    const out: LlmMessage[] = [];
    for (const m of stored) {
      if (m.kind === "tool") continue;
      if (!m.content.trim()) continue;
      if (m.role === "user") {
        out.push({ role: "user", content: m.content, timestamp: m.timestamp });
      } else {
        out.push({
          role: "assistant",
          content: [{ type: "text", text: m.content }],
          api: this.model.api,
          provider: this.model.provider,
          model: this.model.name,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          stopReason: "stop",
          timestamp: m.timestamp,
        });
      }
    }
    return out;
  }

  getToolPermissions(): ToolPermission[] {
    const disabled = this.db.getDisabledTools();
    return this.allTools.map((t) => ({
      name: t.name,
      label: t.label,
      description: t.description,
      enabled: !disabled.includes(t.name),
    }));
  }

  setToolPermissions(disabledNames: string[]): void {
    this.db.setDisabledTools(disabledNames);
    this.agent.state.tools = this.allTools.filter((t) => !disabledNames.includes(t.name));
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

  async prompt(text: string, attachments?: Attachment[]): Promise<void> {
    try {
      this.pendingAttachments = attachments ?? [];

      const activeChat = await this.bridge.getActiveChat();
      let enrichedText = text;
      if (activeChat) {
        const label = activeChat.isGroup ? "群组" : "联系人";
        enrichedText = `[当前聊天: ${label} "${activeChat.name}" (${activeChat.chatId})]\n${text}`;
      }

      const images: ImageContent[] = [];
      for (const att of this.pendingAttachments) {
        if (!att.mimeType.startsWith("image/") || !att.filePath) continue;
        const buf = readFileSync(att.filePath);
        images.push({ type: "image", data: buf.toString("base64"), mimeType: att.mimeType });
      }
      await this.agent.prompt(enrichedText, images.length ? images : undefined);
    } catch (err) {
      this.send("agent:error", { message: (err as Error).message });
    }
  }

  close() {
    this.db.close();
  }
}
