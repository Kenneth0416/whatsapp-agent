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
    bypassCSP: false,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--disable-features=AutomationControlled",
      "--no-first-run",
      "--no-default-browser-check",
    ],
    viewport: { width: 1280, height: 800 },
  });

  const page = context.pages()[0] || (await context.newPage());

  // Remove Playwright's navigator.webdriver flag
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
  });

  // Selectively relax only script-src in CSP via route interception
  await page.route("**/*", async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    const csp = headers["content-security-policy"];
    if (csp) {
      headers["content-security-policy"] = csp.replace(
        /script-src\s+[^;]*/gi,
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:"
      );
    }
    await route.fulfill({ response, headers });
  });

  await page.goto(WHATSAPP_URL, { waitUntil: "domcontentloaded" });

  return { context, page };
}

export function onPageCrash(page: Page, callback: () => void): void {
  page.on("crash", callback);
  page.on("close", callback);
}
