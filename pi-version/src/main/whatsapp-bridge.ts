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
