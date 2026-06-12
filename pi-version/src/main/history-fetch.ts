/**
 * Re-fetch recent messages for a chat from WhatsApp, merge them into the
 * database, then return the latest `limit` messages for that chat.
 *
 * Why this exists: the DB only ever sees messages via `startMessageListener`
 * (live in-process events) and a one-shot initial sync on launch. Both can
 * miss messages (multi-device sends, listener drops on reconnect, background
 * tab, etc.) which then never reach the LLM's `get_history` summary because
 * the previous implementation short-circuited to the stale DB row set.
 *
 * Calling `bridge.getRecentMessages` on every tool invocation re-establishes
 * a fresh slice, and `wa_msg_id` is `UNIQUE` in the schema, so re-inserts are
 * silently ignored by `INSERT OR IGNORE`.
 */
import type { Database } from "./database.js";
import type { WhatsAppBridge } from "./whatsapp-bridge.js";
import type { Message } from "../shared/types.js";

/**
 * The view the tool layer receives per message. Mirrors the `Message` shape
 * (so image / file metadata survives) — the tool is responsible for
 * translating this into multimodal `AgentToolResult.content` blocks.
 */
export type HistoryMessageView = Message;

export async function fetchHistory(
  bridge: WhatsAppBridge,
  db: Database,
  chatId: string,
  limit: number
): Promise<HistoryMessageView[]> {
  const fresh = await bridge.getRecentMessages(chatId, limit);
  for (const msg of fresh) db.insertMessage(msg);

  return db.getMessagesByChat(chatId, limit);
}
