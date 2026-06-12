import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import fs from "fs";
import { Database } from "../database.js";
import { fetchHistory } from "../history-fetch.js";
import type { Message } from "../types.js";

const TEST_DB = "data/test-history-fetch.db";

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    chat_id: "kenny@c.us",
    sender_id: "kenny@c.us",
    sender_name: "Kenny",
    content: "hello",
    direction: "incoming",
    is_group: false,
    timestamp: Date.now(),
    wa_msg_id: `msg_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

describe("fetchHistory", () => {
  let db: Database;

  beforeEach(() => {
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
    db = new Database(TEST_DB);
  });

  afterEach(() => {
    db.close();
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  });

  it("surfaces messages that the live listener missed (regression)", async () => {
    // Old message landed via listener on a previous day.
    const oldMsg = makeMessage({
      content: "舊訊息",
      timestamp: 1_700_000_000_000,
      wa_msg_id: "old_1",
    });
    db.insertMessage(oldMsg);

    // A brand-new message exists on the WhatsApp side that the live
    // listener never saw (e.g. listener was disconnected).
    const freshMsg = makeMessage({
      content: "今晚六點半方便嗎",
      timestamp: 1_717_000_000_000,
      wa_msg_id: "fresh_1",
    });

    const fetcher = async (_chatId: string, _limit: number) => [freshMsg];

    const result = await fetchHistory(fetcher, db, "kenny@c.us", 20);
    assert.equal(result.length, 2, "should return both old + fresh");
    assert.equal(result[0].content, "舊訊息", "ordered ascending by timestamp");
    assert.equal(result[1].content, "今晚六點半方便嗎", "latest message must be present");

    const stored = db.getMessagesByChat("kenny@c.us", 20);
    assert.equal(stored.length, 2);
    assert.ok(stored.some((m) => m.wa_msg_id === "fresh_1"));
  });

  it("deduplicates rows that the fetcher already had in the DB", async () => {
    db.insertMessage(makeMessage({ content: "a", timestamp: 1, wa_msg_id: "x" }));
    db.insertMessage(makeMessage({ content: "b", timestamp: 2, wa_msg_id: "y" }));
    const fetcher = async () => [
      makeMessage({ content: "a", timestamp: 1, wa_msg_id: "x" }),
      makeMessage({ content: "b", timestamp: 2, wa_msg_id: "y" }),
    ];
    const result = await fetchHistory(fetcher, db, "kenny@c.us", 20);
    assert.equal(result.length, 2, "duplicates must not appear twice");
  });

  it("respects the limit after merging fresh + stored rows", async () => {
    for (let i = 0; i < 3; i++) {
      db.insertMessage(
        makeMessage({ content: `old_${i}`, timestamp: 100 + i, wa_msg_id: `old_${i}` }),
      );
    }
    const fresh = [
      makeMessage({ content: "new_0", timestamp: 200, wa_msg_id: "new_0" }),
      makeMessage({ content: "new_1", timestamp: 201, wa_msg_id: "new_1" }),
    ];
    const fetcher = async () => fresh;
    const result = await fetchHistory(fetcher, db, "kenny@c.us", 3);
    assert.equal(result.length, 3);
    assert.deepEqual(
      result.map((r) => r.content),
      ["old_2", "new_0", "new_1"],
    );
  });

  it("always invokes the fetcher even when DB already has rows for the chat", async () => {
    // Regression: the previous implementation short-circuited on
    // `messages.length === 0`, so once the DB had any rows for a chat,
    // the fetcher was never consulted again. New messages from the live
    // listener could never reach the LLM's summary.
    db.insertMessage(makeMessage({ content: "stale", timestamp: 1, wa_msg_id: "stale" }));
    let calls = 0;
    const fresh = makeMessage({ content: "live", timestamp: 999, wa_msg_id: "live" });
    const fetcher = async () => {
      calls += 1;
      return [fresh];
    };
    await fetchHistory(fetcher, db, "kenny@c.us", 20);
    assert.equal(calls, 1, "fetcher must run on every fetchHistory call");
  });
});
