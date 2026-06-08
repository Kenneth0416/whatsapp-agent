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
