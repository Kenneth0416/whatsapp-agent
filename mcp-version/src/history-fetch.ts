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
 * Calling the fetcher on every tool invocation re-establishes a fresh slice,
 * and `wa_msg_id` is `UNIQUE` in the schema, so re-inserts are silently
 * ignored by `INSERT OR IGNORE`.
 */
import type { Database } from "./database.js";
import type { Message } from "./types.js";

export type RecentMessagesFetcher = (chatId: string, limit: number) => Promise<Message[]>;

export interface HistoryMessageView {
  sender_name: string | null;
  content: string;
  direction: "incoming" | "outgoing";
  timestamp: number;
}

export async function fetchHistory(
  fetcher: RecentMessagesFetcher,
  db: Database,
  chatId: string,
  limit: number
): Promise<HistoryMessageView[]> {
  const fresh = await fetcher(chatId, limit);
  for (const msg of fresh) db.insertMessage(msg);

  return db.getMessagesByChat(chatId, limit).map(toView);
}

function toView(m: Message): HistoryMessageView {
  return {
    sender_name: m.sender_name,
    content: m.content,
    direction: m.direction,
    timestamp: m.timestamp,
  };
}
