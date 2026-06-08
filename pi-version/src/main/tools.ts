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
