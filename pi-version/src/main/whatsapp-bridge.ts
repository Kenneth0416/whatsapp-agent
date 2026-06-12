import type { WebContents } from "electron";
import { createRequire } from "module";
import { readFileSync } from "fs";
import { writeFile } from "fs/promises";
import path from "path";
import type { Message, ChatInfo, ContactMatch, MediaKind } from "../shared/types.js";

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

/** WPP message types whose binary payload we want to persist to disk. */
const DOWNLOADABLE_TYPES: ReadonlySet<string> = new Set([
  "image",
  "document",
  "sticker",
  "ptt",
  "audio",
]);

export interface BridgeOptions {
  /** Directory under which downloaded media files are stored. Must exist. */
  mediaDir: string;
}

export interface WhatsAppBridge {
  injectWaJs(): Promise<void>;
  isAuthenticated(): Promise<boolean>;
  waitForAuth(timeoutMs?: number): Promise<boolean>;
  startConnectionMonitor(onStatusChange: (connected: boolean) => void): void;
  stopConnectionMonitor(): void;
  startMessageListener(onMessage: (msg: Message) => void): Promise<void>;
  checkNumberExists(phone: string): Promise<boolean>;
  sendMessage(chatId: string, text: string): Promise<Message>;
  sendImage(chatId: string, filePath: string, mimeType: string, caption?: string): Promise<Message>;
  sendFile(chatId: string, filePath: string, mimeType: string, fileName: string, caption?: string): Promise<Message>;
  openChat(chatId: string): Promise<void>;
  getActiveChat(): Promise<{ chatId: string; name: string; isGroup: boolean } | null>;
  listChats(): Promise<ChatInfo[]>;
  getRecentMessages(chatId: string, count: number): Promise<Message[]>;
  findContact(query: string): Promise<ContactMatch[]>;
  logout(): Promise<void>;
}

/** Raw row returned by the in-page WPP evaluation, before media persistence. */
interface RawMessageRow extends Omit<Message, "media_kind" | "media_mime" | "media_filename" | "media_path"> {
  _media?: { data: unknown; mimetype?: string; filename?: string } | null;
}

/** Decoded payload from WPP.msgs.getMedia's `data:...;base64,...` URL. */
interface DecodedMedia {
  mime: string;
  bytes: Buffer;
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function humanDelay(textLength: number): number {
  const typingTime = Math.min(textLength * 30, 4000);
  const jitter = 500 + Math.random() * 1500;
  return typingTime + jitter;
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

function decodeDataUrl(dataUrl: string): DecodedMedia | null {
  const m = /^data:([^;]+)(;base64)?,(.*)$/.exec(dataUrl);
  if (!m) return null;
  const mime = m[1] || "application/octet-stream";
  const isBase64 = Boolean(m[2]);
  const payload = m[3] || "";
  const bytes = isBase64
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  return { mime, bytes };
}

/**
 * Persist the `_media` blob returned by WPP.msgs.getMedia() to disk under
 * `mediaDir` and attach the resulting path / mime / kind onto the message.
 * WPP returns `{ data: "data:<mime>;base64,...", mimetype?, filename? }`.
 */
async function persistMedia(row: RawMessageRow, mediaDir: string): Promise<Message> {
  const { _media, ...rest } = row;
  if (!_media) return rest;

  const dataUrl = typeof _media.data === "string" ? _media.data : null;
  if (!dataUrl) return rest;

  const decoded = decodeDataUrl(dataUrl);
  if (!decoded) return rest;

  const mime = _media.mimetype || decoded.mime || "application/octet-stream";
  const kind: MediaKind = mime.startsWith("image/") ? "image" : "file";
  const extFromMime = mime.split("/")[1]?.split(";")[0] || "bin";
  const baseId = rest.wa_msg_id || `${rest.timestamp}`;
  const originalName = _media.filename?.replace(/[^\w.\-]+/g, "_").slice(0, 80);
  const filename = kind === "file" && originalName
    ? originalName
    : `${baseId}.${extFromMime}`;
  const filePath = path.join(mediaDir, filename);

  try {
    await writeFile(filePath, decoded.bytes);
  } catch {
    // Disk write failed (permission, full disk, …). Fall through and
    // return the message without media — caller still has the placeholder
    // text.
    return rest;
  }

  return {
    ...rest,
    media_kind: kind,
    media_mime: mime,
    media_filename: _media.filename ?? filename,
    media_path: filePath,
  };
}

export function createWhatsAppBridge(wc: WebContents, opts: BridgeOptions): WhatsAppBridge {
  const { mediaDir } = opts;
  // setInterval handle is an explicit exception to the ReturnType<> rule.
  let monitorTimer: ReturnType<typeof setInterval> | null = null;
  const downloadableJson = JSON.stringify([...DOWNLOADABLE_TYPES]);

  return {
    async injectWaJs() {
      const appReady = await poll(
        wc,
        `(() => { const app = document.querySelector("#app"); return app && app.children.length > 0; })()`,
        60_000
      );
      if (!appReady) throw new Error("WhatsApp Web failed to load");

      // Inject wa-js via executeJavaScript (bypasses CSP via Chromium Runtime.evaluate)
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
      try {
        return await wc.executeJavaScript(`window.WPP.conn.isAuthenticated()`);
      } catch {
        return false;
      }
    },

    async waitForAuth(timeoutMs = 120_000) {
      return poll(wc, `window.WPP.conn.isAuthenticated()`, timeoutMs, 1000);
    },

    startConnectionMonitor(onStatusChange) {
      let lastConnected = true;
      const check = async () => {
        try {
          const authed = await wc.executeJavaScript(`
            (() => {
              try { return window.WPP.conn.isAuthenticated(); }
              catch { return false; }
            })()
          `);
          if (authed !== lastConnected) {
            lastConnected = authed;
            onStatusChange(authed);
          }
        } catch {
          if (lastConnected) {
            lastConnected = false;
            onStatusChange(false);
          }
        }
      };
      monitorTimer = setInterval(check, 5000);
    },

    stopConnectionMonitor() {
      if (monitorTimer) {
        clearInterval(monitorTimer);
        monitorTimer = null;
      }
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

      wc.ipc.on("wa:new-message-raw", (_event: unknown, raw: RawMessageRow) => {
        const { _media: _ignored, ...rest } = raw;
        void _ignored;
        // Live listener never pre-downloads media; it's fetched on demand by
        // get_history. Strip the internal field so the public Message shape
        // stays clean.
        onMessage(rest as Message);
      });
    },

    async checkNumberExists(phone) {
      const digits = phone.replace(/[^0-9]/g, "");
      return wc.executeJavaScript(`
        (async () => {
          try {
            const result = await window.WPP.contact.queryExists(${JSON.stringify(digits + "@c.us")});
            return !!result;
          } catch { return false; }
        })()
      `);
    },

    async sendMessage(chatId, text) {
      // Typing indicator — best effort, must not block sending
      try {
        await wc.executeJavaScript(
          `window.WPP.chat.markIsComposing(${JSON.stringify(chatId)}).catch(() => {})`
        );
        await sleep(humanDelay(text.length));
        await wc.executeJavaScript(
          `window.WPP.chat.markIsPaused(${JSON.stringify(chatId)}).catch(() => {})`
        );
      } catch {}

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

    async sendImage(chatId, filePath, mimeType, caption) {
      const fileData = readFileSync(filePath);
      const dataUrl = `data:${mimeType};base64,${fileData.toString("base64")}`;
      // Typing indicator — best effort
      try {
        await wc.executeJavaScript(
          `window.WPP.chat.markIsComposing(${JSON.stringify(chatId)}).catch(() => {})`
        );
        await sleep(1000 + Math.random() * 2000);
        await wc.executeJavaScript(
          `window.WPP.chat.markIsPaused(${JSON.stringify(chatId)}).catch(() => {})`
        );
      } catch {}

      const result = await wc.executeJavaScript(`
        (async () => {
          const sent = await window.WPP.chat.sendFileMessage(
            ${JSON.stringify(chatId)},
            ${JSON.stringify(dataUrl)},
            { type: "image", caption: ${JSON.stringify(caption || "")} }
          );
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
        content: caption || "[Image]",
        direction: "outgoing" as const,
        is_group: chatId.endsWith("@g.us"),
        timestamp: result.timestamp,
        wa_msg_id: result.wa_msg_id,
      };
    },

    async sendFile(chatId, filePath, mimeType, fileName, caption) {
      const fileData = readFileSync(filePath);
      const dataUrl = `data:${mimeType};base64,${fileData.toString("base64")}`;

      let wppType = "document";
      if (mimeType.startsWith("image/")) wppType = "image";
      else if (mimeType.startsWith("video/")) wppType = "video";
      else if (mimeType.startsWith("audio/")) wppType = "audio";

      try {
        await wc.executeJavaScript(
          `window.WPP.chat.markIsComposing(${JSON.stringify(chatId)}).catch(() => {})`
        );
        await sleep(800 + Math.random() * 1200);
        await wc.executeJavaScript(
          `window.WPP.chat.markIsPaused(${JSON.stringify(chatId)}).catch(() => {})`
        );
      } catch {}

      const result = await wc.executeJavaScript(`
        (async () => {
          const sent = await window.WPP.chat.sendFileMessage(
            ${JSON.stringify(chatId)},
            ${JSON.stringify(dataUrl)},
            {
              type: ${JSON.stringify(wppType)},
              caption: ${JSON.stringify(caption || "")},
              filename: ${JSON.stringify(fileName)},
            }
          );
          return {
            wa_msg_id: (sent.id && sent.id.id) || (sent.id && sent.id._serialized) || "",
            timestamp: (sent.t || Math.floor(Date.now() / 1000)) * 1000,
          };
        })()
      `);

      const contentLabel = wppType === "image" ? (caption || "[Image]")
        : wppType === "video" ? "[Video]"
        : wppType === "audio" ? "[Audio]"
        : `[${fileName}]`;

      return {
        chat_id: chatId,
        sender_id: "me",
        sender_name: "Me",
        content: contentLabel,
        direction: "outgoing" as const,
        is_group: chatId.endsWith("@g.us"),
        timestamp: result.timestamp,
        wa_msg_id: result.wa_msg_id,
      };
    },

    async openChat(chatId) {
      await wc.executeJavaScript(
        `window.WPP.chat.openChatBottom(${JSON.stringify(chatId)})`
      );
    },

    async getActiveChat() {
      try {
        return await wc.executeJavaScript(`
          (() => {
            try {
              const chat = window.WPP.chat.getActiveChat();
              if (!chat) return null;
              return {
                chatId: (chat.id && chat.id.toString()) || "",
                name: chat.name || chat.formattedTitle || (chat.id && chat.id.toString()) || "",
                isGroup: chat.isGroup || false,
              };
            } catch { return null; }
          })()
        `);
      } catch {
        return null;
      }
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
      const rows = (await wc.executeJavaScript(`
        (async () => {
          const typeMap = ${typeMapJson};
          const downloadable = new Set(${downloadableJson});
          try {
            const msgs = await window.WPP.chat.getMessages(${JSON.stringify(chatId)}, { count: ${count} });
            return await Promise.all(msgs
              .filter((m) => m.type !== "protocol" && !m.isStatusV3)
              .map(async (m) => {
                const isFromMe = m.id?.fromMe || false;
                let content;
                if (m.type === "chat") { content = m.body || ""; }
                else { content = typeMap[m.type] || ("[" + m.type + "]"); }

                // For image / document / sticker / audio / ptt, try to download
                // the binary so the model can see the actual content (image) or
                // so the renderer can open the file later. Failures are
                // non-fatal — the message is still inserted with the placeholder
                // text content.
                let media = null;
                if (downloadable.has(m.type)) {
                  try {
                    const r = await window.WPP.msgs.getMedia(m);
                    if (r && r.data) media = r;
                  } catch { /* message might be expired or not yet downloaded */ }
                }

                return {
                  chat_id: ${JSON.stringify(chatId)},
                  sender_id: (m.sender && m.sender._serialized) || (m.sender && m.sender.id && m.sender.id.toString()) || (m.from && m.from.toString()) || "",
                  sender_name: m.notifyName || m.senderName || null,
                  content: content || "",
                  direction: isFromMe ? "outgoing" : "incoming",
                  is_group: m.isGroupMsg || false,
                  timestamp: (m.t || Math.floor(Date.now() / 1000)) * 1000,
                  wa_msg_id: (m.id && m.id.id) || (m.id && m.id._serialized) || "",
                  _media: media,
                };
              }));
          } catch (e) {
            return { __error: (e && e.message) || String(e) };
          }
        })()
      `)) as RawMessageRow[] | { __error: string }[];

      if (Array.isArray(rows) && rows.length === 1 && rows[0] && typeof rows[0] === "object" && "__error" in rows[0]) {
        throw new Error(rows[0].__error);
      }
      const dataRows = rows as RawMessageRow[];
      return Promise.all(dataRows.map((row) => persistMedia(row, mediaDir)));
    },

    async findContact(query) {
      return wc.executeJavaScript(`
        (async () => {
          const contacts = await window.WPP.contact.list();
          const lower = ${JSON.stringify(query.toLowerCase())};
          const digits = lower.replace(/[^0-9]/g, "");
          return contacts
            .filter((c) => {
              const name = (c.name || c.pushname || c.formattedName || "").toLowerCase();
              const cid = (c.id && c.id._serialized) || (c.id && c.id.toString()) || "";
              if (name.includes(lower)) return true;
              if (digits.length >= 6 && cid.replace(/[^0-9]/g, "").includes(digits)) return true;
              return false;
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
