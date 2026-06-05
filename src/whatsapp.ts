import type { Page } from "playwright";
import { createRequire } from "module";
import type { Message, ChatInfo, ContactMatch } from "./types.js";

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

export async function injectWaJs(page: Page): Promise<void> {
  // Wait for WhatsApp Web app to load before injecting
  await page.waitForFunction(
    () => {
      // WhatsApp Web's app shell is ready when the #app element has children
      const app = document.querySelector("#app");
      return app && app.children.length > 0;
    },
    null,
    { timeout: 60_000 }
  );

  const waJsPath = require.resolve("@wppconnect/wa-js");
  await page.addScriptTag({ path: waJsPath });

  // Wait for WPP to initialize with WhatsApp's internal modules
  await page.waitForFunction(
    () => {
      const wpp = (window as any).WPP;
      if (!wpp) return false;
      return wpp.isReady || wpp.loader?.isReady;
    },
    null,
    { timeout: 60_000 }
  );
}

export async function waitForAuth(page: Page): Promise<boolean> {
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );
  if (isAuth) return true;

  console.log("Please scan the QR code in the browser...");
  await page.waitForFunction(
    () => (window as any).WPP.conn.isAuthenticated(),
    null,
    { timeout: 120_000 }
  );
  return true;
}

export async function startMessageListener(
  page: Page,
  onMessage: (msg: Message) => void
): Promise<void> {
  await page.exposeFunction("__onWaMessage", (raw: any) => {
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

  await page.evaluate((typeMap) => {
    const WPP = (window as any).WPP;
    WPP.on("chat.new_message", (msg: any) => {
      if (msg.type === "protocol" || msg.isStatusV3) return;

      const isFromMe = msg.id?.fromMe || false;
      let content: string;
      if (msg.type === "chat") {
        content = msg.body || "";
      } else {
        content = typeMap[msg.type] || `[${msg.type}]`;
      }

      (window as any).__onWaMessage({
        chat_id: msg.from?.toString() || msg.chatId?.toString() || "",
        sender_id: msg.sender?._serialized || msg.sender?.id?.toString() || msg.from?.toString() || "",
        sender_name: msg.notifyName || msg.senderName || null,
        content,
        direction: isFromMe ? "outgoing" : "incoming",
        is_group: msg.isGroupMsg || false,
        timestamp: (msg.t || Math.floor(Date.now() / 1000)) * 1000,
        wa_msg_id: msg.id?.id || msg.id?._serialized || "",
      });
    });
  }, MESSAGE_TYPE_MAP);
}

export async function sendMessage(
  page: Page,
  chatId: string,
  text: string
): Promise<Message> {
  const result = await page.evaluate(
    async ({ chatId, text }) => {
      const WPP = (window as any).WPP;
      const sent = await WPP.chat.sendTextMessage(chatId, text);
      return {
        wa_msg_id: sent.id?.id || sent.id?._serialized || "",
        timestamp: (sent.t || Math.floor(Date.now() / 1000)) * 1000,
      };
    },
    { chatId, text }
  );

  return {
    chat_id: chatId,
    sender_id: "me",
    sender_name: "Me",
    content: text,
    direction: "outgoing",
    is_group: chatId.endsWith("@g.us"),
    timestamp: result.timestamp,
    wa_msg_id: result.wa_msg_id,
  };
}

export async function listChats(page: Page): Promise<ChatInfo[]> {
  return page.evaluate(async () => {
    const WPP = (window as any).WPP;
    const chats = await WPP.chat.list();
    return chats.slice(0, 30).map((chat: any) => ({
      chat_id: chat.id?.toString() || "",
      name: chat.name || chat.formattedTitle || chat.id?.toString() || "",
      is_group: chat.isGroup || false,
      unread_count: chat.unreadCount || 0,
    }));
  });
}

export async function getRecentMessages(
  page: Page,
  chatId: string,
  count: number
): Promise<Message[]> {
  return page.evaluate(
    async ({ chatId, count, typeMap }) => {
      const WPP = (window as any).WPP;
      const msgs = await WPP.chat.getMessages(chatId, { count });
      return msgs
        .filter((m: any) => m.type !== "protocol" && !m.isStatusV3)
        .map((m: any) => {
          const isFromMe = m.id?.fromMe || false;
          let content: string;
          if (m.type === "chat") {
            content = m.body || "";
          } else {
            content = typeMap[m.type] || `[${m.type}]`;
          }
          return {
            chat_id: chatId,
            sender_id: m.sender?._serialized || m.sender?.id?.toString() || m.from?.toString() || "",
            sender_name: m.notifyName || m.senderName || null,
            content: content || "",
            direction: isFromMe ? "outgoing" : "incoming",
            is_group: m.isGroupMsg || false,
            timestamp: (m.t || Math.floor(Date.now() / 1000)) * 1000,
            wa_msg_id: m.id?.id || m.id?._serialized || "",
          };
        });
    },
    { chatId, count, typeMap: MESSAGE_TYPE_MAP }
  );
}

export async function logout(page: Page): Promise<void> {
  await page.evaluate(() => (window as any).WPP.conn.logout());
}

export async function findContact(
  page: Page,
  query: string
): Promise<ContactMatch[]> {
  return page.evaluate(async (query) => {
    const WPP = (window as any).WPP;
    const contacts = await WPP.contact.list();
    const lower = query.toLowerCase();
    return contacts
      .filter((c: any) => {
        const name = (c.name || c.pushname || c.formattedName || "").toLowerCase();
        return name.includes(lower);
      })
      .slice(0, 10)
      .map((c: any) => ({
        id: c.id?.toString() || "",
        name: c.name || c.pushname || c.formattedName || c.id?.toString() || "",
      }));
  }, query);
}
