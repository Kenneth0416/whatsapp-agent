import { launchBrowser } from "./browser.js";
import { injectWaJs, waitForAuth } from "./whatsapp.js";

async function main(): Promise<void> {
  console.log("WhatsApp Login\n");
  console.log("Launching browser...");

  const { context, page } = await launchBrowser();

  console.log("Injecting wa-js...");
  await injectWaJs(page);

  console.log("Waiting for authentication...");
  const isAuth = await page.evaluate(() =>
    (window as any).WPP.conn.isAuthenticated()
  );

  if (isAuth) {
    console.log("\nAlready logged in! Session is valid.");
  } else {
    console.log("\nPlease scan the QR code in the browser window...");
    await waitForAuth(page);
    console.log("\nLogin successful! Session saved.");
  }

  console.log("You can now close this window and start the MCP server.");
  console.log("Run: npm run start:mcp\n");

  await new Promise((resolve) => setTimeout(resolve, 3000));
  await context.close();
}

main().catch((err) => {
  console.error("Login failed:", err.message);
  process.exit(1);
});
