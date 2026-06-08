import { app, BrowserWindow, BrowserView, ipcMain, session } from "electron";
import path from "path";
import { readFileSync } from "fs";
import { createWhatsAppBridge } from "./whatsapp-bridge.js";
import { Database } from "./database.js";
import { AgentRuntime } from "./agent-runtime.js";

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
let mainWindow: BrowserWindow;
let waView: BrowserView;
let agentRuntime: AgentRuntime;
let splitRatio = 0.6;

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

function updateLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const waWidth = Math.round(width * splitRatio);

  if (waView) {
    waView.setBounds({ x: 0, y: 0, width: waWidth, height });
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

  // Navigate WhatsApp
  mainWindow.webContents.send("whatsapp:status", { status: "authenticating" });
  await waView.webContents.loadURL(WHATSAPP_URL);

  // Initialize WhatsApp bridge
  const bridge = createWhatsAppBridge(waView.webContents);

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

    // Initialize database
    const db = new Database("data/messages.db");

    // Sync recent messages
    const chats = await bridge.listChats();
    for (const chat of chats.slice(0, 10)) {
      const messages = await bridge.getRecentMessages(chat.chat_id, 50);
      for (const msg of messages) {
        if (!db.hasMessage(msg.wa_msg_id)) db.insertMessage(msg);
      }
    }

    // Start message listener
    await bridge.startMessageListener((msg) => {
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
    agentRuntime = new AgentRuntime(mainWindow, bridge, db);
    mainWindow.webContents.send("agent:ready", { model: agentRuntime.modelName });
    mainWindow.webContents.send("whatsapp:status", { status: "ready" });

    // Handle crash
    waView.webContents.on("render-process-gone", () => {
      mainWindow.webContents.send("whatsapp:status", { status: "crashed" });
    });

  } catch (err) {
    mainWindow.webContents.send("agent:error", { message: (err as Error).message });
  }
}

// IPC handlers
ipcMain.handle("agent:prompt", async (_event, text: string) => {
  if (agentRuntime) await agentRuntime.prompt(text);
});

ipcMain.handle("agent:abort", async () => {
  // Future: implement abort via agent.abort() if available
});

ipcMain.on("resize:set-split", (_event, ratio: number) => {
  splitRatio = Math.max(0.2, Math.min(0.8, ratio));
  updateLayout();
});

// App lifecycle
app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (agentRuntime) agentRuntime.close();
  app.quit();
});
