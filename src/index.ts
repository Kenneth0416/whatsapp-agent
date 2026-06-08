import type { Page } from "playwright";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { launchBrowser, onPageCrash } from "./browser.js";
import { injectWaJs, waitForAuth, startMessageListener, listChats, getRecentMessages } from "./whatsapp.js";
import { Database } from "./database.js";
import { createMcpServer } from "./mcp.js";

async function syncRecentMessages(page: Page, db: Database): Promise<void> {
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

  if (synced > 0) {
    process.stderr.write(`Synced ${synced} messages\n`);
  }
}

async function main(): Promise<void> {
  // All status output goes to stderr (stdout is reserved for MCP protocol)
  process.stderr.write("Starting WhatsApp MCP Server...\n");

  // 1. Launch browser
  const { page } = await launchBrowser();

  // 2. Inject wa-js
  await injectWaJs(page);

  // 3. Check authentication
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );
  if (!isAuth) {
    process.stderr.write("ERROR: Not authenticated. Run 'npm run login' first.\n");
    process.exit(1);
  }
  process.stderr.write("Authenticated.\n");

  // 4. Initialize database
  const db = new Database("data/messages.db");

  // 5. Sync recent messages
  await syncRecentMessages(page, db);

  // 6. Start background message listener
  await startMessageListener(page, (msg) => {
    db.insertMessage(msg);
  });

  // 7. Handle page crash
  onPageCrash(page, () => {
    process.stderr.write("Browser crashed. Exiting.\n");
    db.close();
    process.exit(1);
  });

  // 8. Start MCP server on stdio
  const server = createMcpServer(page, db);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.stderr.write("MCP Server ready.\n");
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`);
  process.exit(1);
});
