import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { Database } from "../database.js";
import type { Message } from "../types.js";
import fs from "fs";

const TEST_DB = "data/test-messages.db";

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    chat_id: "123@c.us",
    sender_id: "456@c.us",
    sender_name: "John",
    content: "Hello",
    direction: "incoming",
    is_group: false,
    timestamp: Date.now(),
    wa_msg_id: `msg_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

describe("Database", () => {
  let db: Database;

  beforeEach(() => {
    db = new Database(TEST_DB);
  });

  afterEach(() => {
    db.close();
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  });

  it("inserts and retrieves a message", () => {
    const msg = makeMessage();
    db.insertMessage(msg);
    const messages = db.getMessagesByChat(msg.chat_id, 10);
    assert.strictEqual(messages.length, 1);
    assert.strictEqual(messages[0].content, "Hello");
    assert.strictEqual(messages[0].sender_name, "John");
  });

  it("deduplicates by wa_msg_id", () => {
    const msg = makeMessage({ wa_msg_id: "unique_1" });
    db.insertMessage(msg);
    db.insertMessage(msg);
    const messages = db.getMessagesByChat(msg.chat_id, 10);
    assert.strictEqual(messages.length, 1);
  });

  it("retrieves messages ordered by timestamp", () => {
    db.insertMessage(makeMessage({ content: "first", timestamp: 100, wa_msg_id: "m1" }));
    db.insertMessage(makeMessage({ content: "second", timestamp: 200, wa_msg_id: "m2" }));
    db.insertMessage(makeMessage({ content: "third", timestamp: 300, wa_msg_id: "m3" }));
    const messages = db.getMessagesByChat("123@c.us", 10);
    assert.strictEqual(messages[0].content, "first");
    assert.strictEqual(messages[2].content, "third");
  });

  it("limits message count", () => {
    for (let i = 0; i < 5; i++) {
      db.insertMessage(makeMessage({ wa_msg_id: `m_${i}`, timestamp: i }));
    }
    const messages = db.getMessagesByChat("123@c.us", 3);
    assert.strictEqual(messages.length, 3);
    // Should return the LATEST 3 (timestamps 2, 3, 4), ordered ascending
    assert.strictEqual(messages[0].timestamp, 2);
    assert.strictEqual(messages[1].timestamp, 3);
    assert.strictEqual(messages[2].timestamp, 4);
  });

  it("returns stats grouped by contact", () => {
    db.insertMessage(makeMessage({ sender_id: "alice@c.us", sender_name: "Alice", wa_msg_id: "a1" }));
    db.insertMessage(makeMessage({ sender_id: "alice@c.us", sender_name: "Alice", wa_msg_id: "a2" }));
    db.insertMessage(makeMessage({ sender_id: "bob@c.us", sender_name: "Bob", wa_msg_id: "b1" }));
    const stats = db.getStats();
    assert.strictEqual(stats.total, 3);
    const alice = stats.by_contact.find((c) => c.sender_name === "Alice");
    assert.strictEqual(alice?.sender_id, "alice@c.us");
    assert.strictEqual(alice?.count, 2);
  });

  it("checks if wa_msg_id exists", () => {
    const msg = makeMessage({ wa_msg_id: "check_me" });
    assert.strictEqual(db.hasMessage("check_me"), false);
    db.insertMessage(msg);
    assert.strictEqual(db.hasMessage("check_me"), true);
  });

  it("returns recent messages across all chats", () => {
    db.insertMessage(makeMessage({ chat_id: "aaa@c.us", content: "old", timestamp: 100, wa_msg_id: "r1" }));
    db.insertMessage(makeMessage({ chat_id: "bbb@c.us", content: "mid", timestamp: 200, wa_msg_id: "r2" }));
    db.insertMessage(makeMessage({ chat_id: "aaa@c.us", content: "new", timestamp: 300, wa_msg_id: "r3" }));
    const messages = db.getRecentMessages(2);
    assert.strictEqual(messages.length, 2);
    assert.strictEqual(messages[0].content, "mid");
    assert.strictEqual(messages[1].content, "new");
  });
});
