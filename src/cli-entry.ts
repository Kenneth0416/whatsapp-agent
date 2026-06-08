import type { Page } from "playwright";
import { launchBrowser, onPageCrash } from "./browser.js";
import { injectWaJs, waitForAuth, startMessageListener, listChats, getRecentMessages } from "./whatsapp.js";
import { Database } from "./database.js";
import { startCli } from "./cli.js";

async function syncRecentMessages(page: Page, db: Database): Promise<void> {
  console.log("Syncing recent messages...");
  const chats = await listChats(page);
  let synced = 0;

  for (const chat of chats.slice(0, 10)) {
    const messages = await getRecentMessages(page, chat.chat_id, 50);
    for (const msg of messages) {
      if (!db.hasMessage(msg.wa_msg_id)) {
        db.insertMessage(msg);
        synced++;
      }
    }
  }

  console.log(`Synced ${synced} new messages from recent chats.`);
}

async function main(): Promise<void> {
  console.log("Starting WhatsApp Bot (CLI mode)...\n");

  console.log("Launching browser...");
  const { page } = await launchBrowser();

  console.log("Injecting wa-js...");
  await injectWaJs(page);

  const authed = await waitForAuth(page);
  if (!authed) {
    console.error("Authentication failed. Exiting.");
    process.exit(1);
  }
  console.log("Authenticated successfully.\n");

  const db = new Database("data/messages.db");

  await syncRecentMessages(page, db);

  await startMessageListener(page, (msg) => {
    db.insertMessage(msg);
    if (msg.direction === "incoming") {
      const sender = msg.sender_name || msg.sender_id;
      console.log(`\n[New Message] ${sender}: ${msg.content}`);
      process.stdout.write("whatsapp> ");
    }
  });
  console.log("Message listener active.\n");

  onPageCrash(page, () => {
    console.error("\nBrowser page crashed or closed. Please restart the bot.");
    db.close();
    process.exit(1);
  });

  startCli(page, db);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
