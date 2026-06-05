import { chromium, type BrowserContext, type Page } from "playwright";
import path from "path";

const SESSION_DIR = path.resolve(".wa-session");
const WHATSAPP_URL = "https://web.whatsapp.com/";

export interface BrowserInstance {
  context: BrowserContext;
  page: Page;
}

export async function launchBrowser(): Promise<BrowserInstance> {
  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false,
    channel: "chrome",
    bypassCSP: true,
    args: ["--disable-blink-features=AutomationControlled"],
    viewport: { width: 1280, height: 800 },
  });

  const page = context.pages()[0] || (await context.newPage());
  await page.goto(WHATSAPP_URL, { waitUntil: "domcontentloaded" });

  return { context, page };
}

export function onPageCrash(page: Page, callback: () => void): void {
  page.on("crash", callback);
  page.on("close", callback);
}
