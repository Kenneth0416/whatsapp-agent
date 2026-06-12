import BetterSqlite3 from "better-sqlite3";
import fs from "fs";
import path from "path";
import type { Message, MessageStats, ChatSession, StoredChatMessage, PatSettings } from "../shared/types.js";

/** Row shape returned by better-sqlite3 SELECT * — superset of Message. */
type MessageRow = {
  id: number;
  chat_id: string;
  sender_id: string;
  sender_name: string | null;
  content: string;
  direction: "incoming" | "outgoing";
  is_group: number;
  timestamp: number;
  wa_msg_id: string;
  media_kind: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_path: string | null;
};

function rowToMessage(r: MessageRow): Message {
  return {
    id: r.id,
    chat_id: r.chat_id,
    sender_id: r.sender_id,
    sender_name: r.sender_name,
    content: r.content,
    direction: r.direction,
    is_group: r.is_group === 1,
    timestamp: r.timestamp,
    wa_msg_id: r.wa_msg_id,
    media_kind: r.media_kind as Message["media_kind"],
    media_mime: r.media_mime,
    media_filename: r.media_filename,
    media_path: r.media_path,
  };
}

export class Database {
  private db: BetterSqlite3.Database;

  private stmtInsert!: BetterSqlite3.Statement;
  private stmtGetByChat!: BetterSqlite3.Statement;
  private stmtGetStats!: BetterSqlite3.Statement;
  private stmtGetTotal!: BetterSqlite3.Statement;
  private stmtHasMessage!: BetterSqlite3.Statement;
  private stmtGetRecent!: BetterSqlite3.Statement;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    this.db = new BetterSqlite3(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.init();

    this.stmtInsert = this.db.prepare(`
      INSERT OR IGNORE INTO messages
        (chat_id, sender_id, sender_name, content, direction, is_group, timestamp, wa_msg_id,
         media_kind, media_mime, media_filename, media_path)
      VALUES
        (@chat_id, @sender_id, @sender_name, @content, @direction, @is_group, @timestamp, @wa_msg_id,
         @media_kind, @media_mime, @media_filename, @media_path)
    `);

    this.stmtGetByChat = this.db.prepare(`
      SELECT * FROM (
        SELECT * FROM messages
        WHERE chat_id = ?
        ORDER BY timestamp DESC
        LIMIT ?
      ) ORDER BY timestamp ASC
    `);

    this.stmtGetTotal = this.db.prepare(
      "SELECT COUNT(*) as count FROM messages"
    );

    this.stmtGetStats = this.db.prepare(
      `SELECT sender_id, sender_name, COUNT(*) as count FROM messages
       GROUP BY sender_id ORDER BY count DESC`
    );

    this.stmtHasMessage = this.db.prepare(
      "SELECT 1 FROM messages WHERE wa_msg_id = ?"
    );

    this.stmtGetRecent = this.db.prepare(`
      SELECT * FROM (
        SELECT * FROM messages
        ORDER BY timestamp DESC
        LIMIT ?
      ) ORDER BY timestamp ASC
    `);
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
        media_kind    TEXT,
        media_mime    TEXT,
        media_filename TEXT,
        media_path    TEXT,
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_chat_id ON messages(chat_id);
      CREATE INDEX IF NOT EXISTS idx_sender_id ON messages(sender_id);
      CREATE INDEX IF NOT EXISTS idx_timestamp ON messages(timestamp);

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id          TEXT PRIMARY KEY,
        session_id  TEXT NOT NULL,
        role        TEXT NOT NULL,
        content     TEXT NOT NULL,
        kind        TEXT DEFAULT 'text',
        timestamp   INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cm_session ON chat_messages(session_id);

      CREATE TABLE IF NOT EXISTS app_settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Forward-only migration for DBs created before the media columns existed.
    // better-sqlite3 throws on duplicate column; swallow so the migration is
    // idempotent across launches.
    for (const col of ["media_kind", "media_mime", "media_filename", "media_path"]) {
      try { this.db.exec(`ALTER TABLE messages ADD COLUMN ${col} TEXT`); } catch { /* already exists */ }
    }
  }

  insertMessage(msg: Message): void {
    this.stmtInsert.run({
      chat_id: msg.chat_id,
      sender_id: msg.sender_id,
      sender_name: msg.sender_name,
      content: msg.content,
      direction: msg.direction,
      is_group: msg.is_group ? 1 : 0,
      timestamp: msg.timestamp,
      wa_msg_id: msg.wa_msg_id,
      media_kind: msg.media_kind ?? null,
      media_mime: msg.media_mime ?? null,
      media_filename: msg.media_filename ?? null,
      media_path: msg.media_path ?? null,
    });
  }

  getMessagesByChat(chatId: string, limit: number): Message[] {
    const rows = this.stmtGetByChat.all(chatId, limit) as MessageRow[];
    return rows.map(rowToMessage);
  }

  getRecentMessages(limit: number): Message[] {
    const rows = this.stmtGetRecent.all(limit) as MessageRow[];
    return rows.map(rowToMessage);
  }

  getStats(): MessageStats {
    const total = (this.stmtGetTotal.get() as { count: number }).count;

    const byContact = this.stmtGetStats.all() as Array<{
      sender_id: string;
      sender_name: string;
      count: number;
    }>;

    return { total, by_contact: byContact };
  }

  hasMessage(waMsgId: string): boolean {
    const row = this.stmtHasMessage.get(waMsgId);
    return row !== undefined;
  }

  // --- Chat session methods ---

  createSession(id: string, title: string, now: number): ChatSession {
    this.db.prepare(
      "INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)"
    ).run(id, title, now, now);
    return { id, title, created_at: now, updated_at: now };
  }

  listSessions(): ChatSession[] {
    return this.db.prepare(
      "SELECT * FROM chat_sessions ORDER BY updated_at DESC"
    ).all() as ChatSession[];
  }

  getSession(id: string): ChatSession | undefined {
    return this.db.prepare(
      "SELECT * FROM chat_sessions WHERE id = ?"
    ).get(id) as ChatSession | undefined;
  }

  updateSessionTitle(id: string, title: string): void {
    this.db.prepare("UPDATE chat_sessions SET title = ? WHERE id = ?").run(title, id);
  }

  touchSession(id: string, now: number): void {
    this.db.prepare("UPDATE chat_sessions SET updated_at = ? WHERE id = ?").run(now, id);
  }

  deleteSession(id: string): void {
    this.db.prepare("DELETE FROM chat_messages WHERE session_id = ?").run(id);
    this.db.prepare("DELETE FROM chat_sessions WHERE id = ?").run(id);
  }

  getLastSessionId(): string | undefined {
    const row = this.db.prepare(
      "SELECT id FROM chat_sessions ORDER BY updated_at DESC LIMIT 1"
    ).get() as { id: string } | undefined;
    return row?.id;
  }

  // --- Chat message methods ---

  saveChatMessage(msg: StoredChatMessage): void {
    this.db.prepare(
      "INSERT OR REPLACE INTO chat_messages (id, session_id, role, content, kind, timestamp) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(msg.id, msg.session_id, msg.role, msg.content, msg.kind ?? "text", msg.timestamp);
    this.touchSession(msg.session_id, msg.timestamp);
  }

  getSessionMessages(sessionId: string): StoredChatMessage[] {
    return this.db.prepare(
      "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY timestamp ASC"
    ).all(sessionId) as StoredChatMessage[];
  }

  // --- Settings methods ---

  getSetting(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)").run(key, value);
  }

  getDisabledTools(): string[] {
    const raw = this.getSetting("disabled_tools");
    if (!raw) return [];
    try { return JSON.parse(raw); } catch { return []; }
  }

  setDisabledTools(names: string[]): void {
    this.setSetting("disabled_tools", JSON.stringify(names));
  }

  // --- PAT (Personal Access Token) methods ---

  getPatSettings(): PatSettings {
    const raw = this.getSetting("pat_settings");
    if (!raw) {
      return { token: "", baseUrl: "https://onyxplat.top", agentName: "whatsapp-pi-agent", enabled: false };
    }
    try {
      return JSON.parse(raw);
    } catch {
      return { token: "", baseUrl: "https://onyxplat.top", agentName: "whatsapp-pi-agent", enabled: false };
    }
  }

  setPatSettings(settings: PatSettings): void {
    this.setSetting("pat_settings", JSON.stringify(settings));
  }

  close(): void {
    this.db.close();
  }
}
