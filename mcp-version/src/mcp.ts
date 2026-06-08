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
