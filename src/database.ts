import BetterSqlite3 from "better-sqlite3";
import fs from "fs";
import path from "path";
import type { Message, MessageStats } from "./types.js";

export class Database {
  private db: BetterSqlite3.Database;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    this.db = new BetterSqlite3(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id       TEXT NOT NULL,
        sender_id     TEXT NOT NULL,
        sender_name   TEXT,
        content       TEXT NOT NULL,
        direction     TEXT NOT NULL,
        is_group      INTEGER DEFAULT 0,
        timestamp     INTEGER NOT NULL,
        wa_msg_id     TEXT UNIQUE,
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_chat_id ON messages(chat_id);
      CREATE INDEX IF NOT EXISTS idx_sender_id ON messages(sender_id);
      CREATE INDEX IF NOT EXISTS idx_timestamp ON messages(timestamp);
    `);
  }

  insertMessage(msg: Message): void {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO messages
        (chat_id, sender_id, sender_name, content, direction, is_group, timestamp, wa_msg_id)
      VALUES
        (@chat_id, @sender_id, @sender_name, @content, @direction, @is_group, @timestamp, @wa_msg_id)
    `);
    stmt.run({
      chat_id: msg.chat_id,
      sender_id: msg.sender_id,
      sender_name: msg.sender_name,
      content: msg.content,
      direction: msg.direction,
      is_group: msg.is_group ? 1 : 0,
      timestamp: msg.timestamp,
      wa_msg_id: msg.wa_msg_id,
    });
  }

  getMessagesByChat(chatId: string, limit: number): Message[] {
    const stmt = this.db.prepare(`
      SELECT * FROM messages
      WHERE chat_id = ?
      ORDER BY timestamp ASC
      LIMIT ?
    `);
    const rows = stmt.all(chatId, limit) as any[];
    return rows.map((r) => ({
      id: r.id,
      chat_id: r.chat_id,
      sender_id: r.sender_id,
      sender_name: r.sender_name,
      content: r.content,
      direction: r.direction,
      is_group: r.is_group === 1,
      timestamp: r.timestamp,
      wa_msg_id: r.wa_msg_id,
    }));
  }

  getStats(): MessageStats {
    const total = (
      this.db.prepare("SELECT COUNT(*) as count FROM messages").get() as any
    ).count;

    const byContact = this.db
      .prepare(
        `SELECT sender_name, COUNT(*) as count FROM messages
         GROUP BY sender_name ORDER BY count DESC`
      )
      .all() as Array<{ sender_name: string; count: number }>;

    return { total, by_contact: byContact };
  }

  hasMessage(waMsgId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM messages WHERE wa_msg_id = ?")
      .get(waMsgId);
    return row !== undefined;
  }

  close(): void {
    this.db.close();
  }
}
