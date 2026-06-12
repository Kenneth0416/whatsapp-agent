import { app, BrowserWindow, BrowserView, ipcMain, session } from "electron";
import path from "path";
import { readFileSync, existsSync, mkdirSync } from "fs";
import { createWhatsAppBridge, type WhatsAppBridge } from "./whatsapp-bridge.js";
import { Database } from "./database.js";
import { AgentRuntime } from "./agent-runtime.js";
import type { SendConfirmRequest, SendConfirmResponse, PatSettings, PatContribution, PatContributionResult, PatProject } from "../shared/types.js";

// Load .env
try {
  const envPath = path.resolve(app.getAppPath(), ".env");
  const envContent = readFileSync(envPath, "utf-8");
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  }
} catch {}

const WHATSAPP_URL = "https://web.whatsapp.com/";
// Width of the always-visible bar strip on the right edge when the chat panel is collapsed.
// WhatsApp's native BrowserView leaves this strip uncovered so the expand bar stays clickable.
const COLLAPSED_BAR_WIDTH = 44;

// Collapse/expand timing. The renderer animates the AI panel with a CSS transition over this
// duration + an easeOutExpo curve (see `.app` in App.css). The native WhatsApp view reflows its
// whole web app on every resize, so animating it frame-by-frame janks; instead we resize it
// exactly ONCE per toggle and use this duration to time that single commit against the slide.
const COLLAPSE_ANIM_MS = 320;

let mainWindow: BrowserWindow;
let waView: BrowserView;
let agentRuntime: AgentRuntime;
let waBridge: WhatsAppBridge;
let db: Database;
let splitRatio = 0.6;
let chatCollapsed = false;
let layoutAnim: ReturnType<typeof setTimeout> | null = null; // pending single WhatsApp resize
let currentWaWidth = 0; // last native width applied to waView; the slide's start point

function createConfirmSend(win: BrowserWindow): (req: SendConfirmRequest) => Promise<SendConfirmResponse> {
  return (request) =>
    new Promise((resolve) => {
      win.webContents.send("send:confirm-request", request);
      const handler = (_event: Electron.IpcMainEvent, response: SendConfirmResponse) => {
        if (response.requestId === request.requestId) {
          ipcMain.removeListener("send:confirm-response", handler);
          resolve(response);
        }
      };
      ipcMain.on("send:confirm-response", handler);
    });
}

function getPreloadPath(name: string): string {
  return path.join(app.getAppPath(), "dist", "main", name);
}

function getRendererPath(): string {
  const devPath = path.join(app.getAppPath(), "src", "renderer", "index.html");
  const prodPath = path.join(app.getAppPath(), "dist", "renderer", "index.html");
  try {
    readFileSync(prodPath);
    return prodPath;
  } catch {
    return devPath;
  }
}

// Resting WhatsApp width for each state. When collapsed it fills everything except the bar
// strip on the right edge, which the renderer uses for the clickable expand bar.
function expandedWaWidth(width: number): number {
  return Math.round(width * splitRatio);
}
function collapsedWaWidth(width: number): number {
  return Math.max(0, width - COLLAPSED_BAR_WIDTH);
}

function setWaBounds(waWidth: number, height: number) {
  if (waView) waView.setBounds({ x: 0, y: 0, width: waWidth, height });
  currentWaWidth = waWidth;
}

// Push the resting geometry to the renderer. `--wa-width` is the EXPANDED anchor (drives
// `.app` margin-left and never changes on collapse, so the chat content never reflows);
// `--collapse-shift` is how far the panel slides when collapsed (drives a CSS transform).
// The renderer's transition on that transform shares this file's curve + duration.
function syncRendererVars(width: number) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const expanded = expandedWaWidth(width);
  const shift = chatCollapsed ? collapsedWaWidth(width) - expanded : 0;
  mainWindow.webContents
    .executeJavaScript(
      `(()=>{const s=document.documentElement.style;` +
        `s.setProperty('--wa-width','${expanded}px');` +
        `s.setProperty('--collapse-shift','${shift}px');})()`
    )
    .catch(() => {});
}

// Instant layout — used on init, window resize, and split-ratio drag (no animation).
function updateLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (layoutAnim) {
    clearTimeout(layoutAnim);
    layoutAnim = null;
  }
  const [width, height] = mainWindow.getContentSize();
  const target = chatCollapsed ? collapsedWaWidth(width) : expandedWaWidth(width);
  setWaBounds(target, height);
  syncRendererVars(width);
}

// Animated layout — used when the user collapses/expands the chat. The renderer slides the AI
// panel smoothly via CSS (cheap, GPU-composited). The native WhatsApp view is resized exactly
// ONCE, because resizing it reflows its whole web app and doing that per frame janks. Since a
// BrowserView always renders above the DOM, a full-width WhatsApp would hide the still-sliding
// panel — so WhatsApp stays at the NARROWER width for the whole slide and snaps to the wider
// width only when it won't cover the panel: expand shrinks immediately at the start; collapse
// grows at the end, timed to land exactly as the panel finishes sliding off.
function animateLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const from = currentWaWidth || expandedWaWidth(width);
  const to = chatCollapsed ? collapsedWaWidth(width) : expandedWaWidth(width);

  // Hand the renderer its target once; CSS transitions the panel from here.
  syncRendererVars(width);

  if (layoutAnim) {
    clearTimeout(layoutAnim);
    layoutAnim = null;
  }
  if (from === to) {
    setWaBounds(to, height);
    return;
  }

  // Stay at the narrower width during the slide (a no-op when collapsing, an immediate shrink
  // when expanding).
  setWaBounds(Math.min(from, to), height);

  if (to > from) {
    // Collapse: commit the single grow when the panel has finished sliding away.
    layoutAnim = setTimeout(() => {
      layoutAnim = null;
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const [w, h] = mainWindow.getContentSize();
      setWaBounds(chatCollapsed ? collapsedWaWidth(w) : expandedWaWidth(w), h);
    }, COLLAPSE_ANIM_MS);
  }
}

async function createWindow() {
  const waSession = session.fromPartition("persist:whatsapp");

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: getPreloadPath("preload-renderer.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Load React renderer in main window
  const rendererPath = getRendererPath();
  if (rendererPath.startsWith("http")) {
    await mainWindow.loadURL(rendererPath);
  } else {
    await mainWindow.loadFile(rendererPath);
  }

  // Create BrowserView for WhatsApp Web
  waView = new BrowserView({
    webPreferences: {
      preload: getPreloadPath("preload-whatsapp.js"),
      contextIsolation: true,
      nodeIntegration: false,
      session: waSession,
    },
  });

  mainWindow.setBrowserView(waView);
  updateLayout();

  mainWindow.on("resize", updateLayout);

  // Derive a clean Chrome UA from Electron's real Chromium version
  const rawUA = waView.webContents.getUserAgent();
  const cleanUA = rawUA.replace(/\s*Electron\/\S+/i, "").replace(/\s*whatsapp-pi-agent\/\S+/i, "");
  waView.webContents.setUserAgent(cleanUA);

  // Append 'unsafe-inline' + blob: to CSP script directives, preserving WhatsApp's own CDN sources
  const CSP_EXTRA = " 'unsafe-inline' 'unsafe-eval' blob: data:";
  waView.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === "content-security-policy") {
        headers[key] = headers[key]!.map((policy: string) => {
          let modified = policy;
          modified = modified.replace(/(script-src-elem\s+[^;]*)/gi, `$1${CSP_EXTRA}`);
          modified = modified.replace(/(script-src\s+[^;]*)/gi, `$1${CSP_EXTRA}`);
          return modified;
        });
      }
    }
    callback({ responseHeaders: headers });
  });

  // Initialize database early so session IPC works before WhatsApp auth.
  // Store under userData so it is writable in a packaged app (Windows: %APPDATA%).
  const dbPath = path.join(app.getPath("userData"), "data", "messages.db");
  db = new Database(dbPath);

  // Ensure the media download directory exists. The bridge writes
  // downloaded image / document binaries here, keyed by wa_msg_id.
  const mediaDir = path.join(app.getPath("userData"), "media");
  mkdirSync(mediaDir, { recursive: true });
  // Navigate WhatsApp
  mainWindow.webContents.send("whatsapp:status", { status: "authenticating" });
  await waView.webContents.loadURL(WHATSAPP_URL);

  // Initialize WhatsApp bridge
  waBridge = createWhatsAppBridge(waView.webContents, { mediaDir });
  const bridge = waBridge;

  try {
    await bridge.injectWaJs();
    const isAuth = await bridge.isAuthenticated();

    if (!isAuth) {
      mainWindow.webContents.send("whatsapp:status", { status: "authenticating" });
      const authed = await bridge.waitForAuth();
      if (!authed) {
        mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
        return;
      }
    }

    mainWindow.webContents.send("whatsapp:status", { status: "authenticated" });
    mainWindow.webContents.send("whatsapp:status", { status: "syncing" });

    // Sync recent messages
    const chats = await bridge.listChats();
    for (const chat of chats.slice(0, 10)) {
      const messages = await bridge.getRecentMessages(chat.chat_id, 50);
      for (const msg of messages) {
        if (!db.hasMessage(msg.wa_msg_id)) db.insertMessage(msg);
      }
    }

    // Start message listener
    await bridge.startMessageListener((msg: import("../shared/types.js").Message) => {
      db.insertMessage(msg);
      if (msg.direction === "incoming") {
        mainWindow.webContents.send("whatsapp:new-message", {
          sender_name: msg.sender_name,
          content: msg.content,
          chat_id: msg.chat_id,
          timestamp: msg.timestamp,
        });
      }
    });

    // Initialize agent
    agentRuntime = new AgentRuntime(mainWindow, bridge, db, createConfirmSend(mainWindow));
    mainWindow.webContents.send("agent:ready", { model: agentRuntime.modelName });
    mainWindow.webContents.send("whatsapp:status", { status: "ready" });

    // Monitor WhatsApp connection — detect logout / disconnect
    bridge.startConnectionMonitor((connected: boolean) => {
      if (mainWindow.isDestroyed()) return;
      if (connected) {
        mainWindow.webContents.send("whatsapp:status", { status: "ready" });
      } else {
        mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
      }
    });

    // Handle renderer crash
    waView.webContents.on("render-process-gone", () => {
      bridge.stopConnectionMonitor();
      mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
    });

  } catch (err) {
    mainWindow.webContents.send("agent:error", { message: (err as Error).message });
  }
}

// IPC handlers
ipcMain.handle("agent:prompt", async (_event, text: string, attachments?: any[]) => {
  if (agentRuntime) await agentRuntime.prompt(text, attachments);
});

ipcMain.handle("agent:abort", async () => {
  // Future: implement abort via agent.abort() if available
});

// Point the agent's LLM context at the session the renderer is showing.
// Pass null to start a fresh context (new chat). No-op until the agent exists;
// the AgentRuntime constructor itself rehydrates the last session on startup,
// and the renderer re-asserts the active session on `agent:ready`.
ipcMain.handle("agent:set-session", (_event, sessionId: string | null) => {
  agentRuntime?.setActiveSession(sessionId);
});

ipcMain.on("resize:set-split", (_event, ratio: number) => {
  splitRatio = Math.max(0.2, Math.min(0.8, ratio));
  updateLayout();
});

ipcMain.on("resize:set-chat-collapsed", (_event, collapsed: boolean) => {
  chatCollapsed = collapsed;
  animateLayout();
});

// Session IPC handlers
ipcMain.handle("session:list", () => db?.listSessions() ?? []);

ipcMain.handle("session:create", (_event, id: string, title: string) => {
  return db?.createSession(id, title, Date.now());
});

ipcMain.handle("session:get-messages", (_event, sessionId: string) => {
  return db?.getSessionMessages(sessionId) ?? [];
});

ipcMain.handle("session:save-message", (_event, msg: any) => {
  db?.saveChatMessage(msg);
});

ipcMain.handle("session:delete", (_event, id: string) => {
  db?.deleteSession(id);
});

ipcMain.handle("session:rename", (_event, id: string, title: string) => {
  db?.updateSessionTitle(id, title);
});

ipcMain.handle("session:get-last-id", () => db?.getLastSessionId());

// Settings IPC handlers
ipcMain.handle("settings:get-tool-permissions", () => {
  return agentRuntime?.getToolPermissions() ?? [];
});

ipcMain.handle("settings:set-tool-permissions", (_event, disabledNames: string[]) => {
  agentRuntime?.setToolPermissions(disabledNames);
});

ipcMain.handle("settings:logout", async () => {
  if (waBridge) {
    await waBridge.logout();
    mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
  }
});

// --- PAT (Personal Access Token) IPC handlers ---

ipcMain.handle("settings:get-pat", () => {
  return db?.getPatSettings() ?? { token: "", baseUrl: "https://onyxplat.top", agentName: "whatsapp-pi-agent", enabled: false };
});

ipcMain.handle("settings:set-pat", (_event, settings: PatSettings) => {
  db?.setPatSettings(settings);
});

ipcMain.handle("pat:test-connection", async (_event, settings: PatSettings): Promise<{ success: boolean; error?: string }> => {
  try {
    const url = `${settings.baseUrl}/api/v1/projects`;
    const resp = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${settings.token}` },
      signal: AbortSignal.timeout(15000),
    });
    return { success: resp.ok };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
});

ipcMain.handle("pat:get-projects", async (_event, settings: PatSettings): Promise<PatProject[]> => {
  try {
    const url = `${settings.baseUrl}/api/v1/projects`;
    const resp = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${settings.token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (resp.ok) {
      const data = await resp.json();
      return (data as any[]).map((p: any) => ({ id: p.id, name: p.name }));
    }
    return [];
  } catch {
    return [];
  }
});

ipcMain.handle("pat:submit-contribution", async (
  _event,
  settings: PatSettings,
  contribution: PatContribution
): Promise<PatContributionResult> => {
  try {
    const url = `${settings.baseUrl}/api/v1/me/contributions`;
    const payload: Record<string, unknown> = {
      summary: contribution.summary,
      kind: contribution.kind ?? "work",
      source_agent: contribution.source_agent ?? settings.agentName,
      visibility: contribution.visibility ?? "project",
    };
    if (contribution.project_id) payload.project_id = contribution.project_id;
    if (contribution.confidence !== undefined) payload.confidence = contribution.confidence;
    if (contribution.repo) payload.repo = contribution.repo;
    if (contribution.branch) payload.branch = contribution.branch;
    if (contribution.sha) payload.sha = contribution.sha;
    if (contribution.files_changed !== undefined) payload.files_changed = contribution.files_changed;
    if (contribution.insertions !== undefined) payload.insertions = contribution.insertions;
    if (contribution.deletions !== undefined) payload.deletions = contribution.deletions;
    if (contribution.diff_summary) payload.diff_summary = contribution.diff_summary;
    if (contribution.local_run_id) payload.local_run_id = contribution.local_run_id;
    if (contribution.client_id) payload.client_id = contribution.client_id;

    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    const data = await resp.json() as Record<string, unknown>;
    return { success: true, event_id: data.event_id as string, deduped: data.deduped as boolean };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
});

// App lifecycle
app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (agentRuntime) agentRuntime.close();
  app.quit();
});
