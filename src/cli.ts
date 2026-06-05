import readline from "readline";
import type { Page } from "playwright";
import type { Database } from "./database.js";
import {
  sendMessage,
  listChats,
  findContact,
  getRecentMessages,
  logout,
} from "./whatsapp.js";

const HELP_TEXT = `
Commands:
  /send <contact> <message>   Send a message to a contact
  /chats                      List recent chats
  /history <contact> [count]  View conversation history (default: 20)
  /stats                      Show message statistics
  /logout                     Logout from WhatsApp and exit
  /help                       Show this help
  /quit                       Exit program
`.trim();

export function startCli(page: Page, db: Database): void {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "whatsapp> ",
  });

  console.log("\nWhatsApp Bot ready. Type /help for commands.\n");
  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) {
      rl.prompt();
      return;
    }

    try {
      await handleCommand(input, page, db);
    } catch (err) {
      console.error("Error:", (err as Error).message);
    }

    rl.prompt();
  });

  rl.on("close", () => {
    console.log("\nGoodbye!");
    process.exit(0);
  });
}

async function handleCommand(
  input: string,
  page: Page,
  db: Database
): Promise<void> {
  const parts = input.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  switch (cmd) {
    case "/send":
      await handleSend(parts.slice(1), page, db);
      break;
    case "/chats":
      await handleChats(page);
      break;
    case "/history":
      await handleHistory(parts.slice(1), page, db);
      break;
    case "/stats":
      handleStats(db);
      break;
    case "/logout":
      await handleLogout(page);
      break;
    case "/help":
      console.log(HELP_TEXT);
      break;
    case "/quit":
      process.exit(0);
      break;
    default:
      console.log(`Unknown command: ${cmd}. Type /help for commands.`);
  }
}

async function handleSend(
  args: string[],
  page: Page,
  db: Database
): Promise<void> {
  if (args.length < 2) {
    console.log("Usage: /send <contact> <message>");
    return;
  }

  const contactQuery = args[0];
  const text = args.slice(1).join(" ");

  const matches = await findContact(page, contactQuery);
  if (matches.length === 0) {
    console.log(`No contact found matching "${contactQuery}".`);
    return;
  }

  let target = matches[0];
  if (matches.length > 1) {
    console.log("Multiple contacts found:");
    matches.forEach((m, i) => console.log(`  ${i + 1}. ${m.name} (${m.id})`));
    console.log(`Sending to: ${target.name}`);
  }

  const msg = await sendMessage(page, target.id, text);
  db.insertMessage(msg);
  console.log(`Sent to ${target.name}: ${text}`);
}

async function handleChats(page: Page): Promise<void> {
  const chats = await listChats(page);
  if (chats.length === 0) {
    console.log("No chats found.");
    return;
  }

  console.log("\nRecent chats:");
  for (const chat of chats) {
    const unread = chat.unread_count > 0 ? ` (${chat.unread_count} unread)` : "";
    const type = chat.is_group ? "[Group]" : "";
    console.log(`  ${type} ${chat.name}${unread}`);
  }
}

async function handleHistory(
  args: string[],
  page: Page,
  db: Database
): Promise<void> {
  if (args.length < 1) {
    console.log("Usage: /history <contact> [count]");
    return;
  }

  const contactQuery = args[0];
  const count = parseInt(args[1]) || 20;

  const matches = await findContact(page, contactQuery);
  if (matches.length === 0) {
    console.log(`No contact found matching "${contactQuery}".`);
    return;
  }

  const target = matches[0];

  // Try DB first
  let messages = db.getMessagesByChat(target.id, count);

  // If DB is empty for this chat, pull from WhatsApp
  if (messages.length === 0) {
    console.log("No local history, fetching from WhatsApp...");
    messages = await getRecentMessages(page, target.id, count);
    for (const msg of messages) {
      db.insertMessage(msg);
    }
  }

  if (messages.length === 0) {
    console.log(`No messages found with ${target.name}.`);
    return;
  }

  console.log(`\nHistory with ${target.name} (${messages.length} messages):\n`);
  for (const msg of messages) {
    const time = new Date(msg.timestamp).toLocaleString();
    const sender = msg.direction === "outgoing" ? "You" : (msg.sender_name || msg.sender_id);
    console.log(`  [${time}] ${sender}: ${msg.content}`);
  }
}

async function handleLogout(page: Page): Promise<void> {
  console.log("Logging out from WhatsApp...");
  await logout(page);
  console.log("Logged out. Session cleared. Exiting.");
  process.exit(0);
}

function handleStats(db: Database): void {
  const stats = db.getStats();
  console.log(`\nTotal messages: ${stats.total}\n`);

  if (stats.by_contact.length === 0) {
    console.log("No message data yet.");
    return;
  }

  console.log("Messages by contact:");
  for (const entry of stats.by_contact) {
    console.log(`  ${entry.sender_name || "Unknown"}: ${entry.count}`);
  }
}
