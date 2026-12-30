/**
 * scripts/wa-bridge/server.mjs
 * Lightweight standalone Node.js WhatsApp Web QR Worker (Baileys, text-only, ZERO media sync).
 * Deploy on Railway / Fly.io / VPS / Mini-PC toko (NOT inside Vercel Serverless!).
 *
 * Security:
 * - Set WA_BRIDGE_SECRET env var (required in production)
 * - Next.js passes `x-wa-bridge-secret` header on every call
 *
 * Zero media burden:
 * - `syncFullHistory: false`
 * - `shouldSyncHistoryMessage: () => false`
 * - Never downloads incoming images/video/audio/stickers
 */

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";

const PORT = Number(process.env.PORT || 8787);
const SECRET = (process.env.WA_BRIDGE_SECRET || "").trim();
const AUTH_DIR = path.resolve(process.env.WA_AUTH_DIR || "./wa-auth");

let sock = null;
let state = "DISCONNECTED"; // DISCONNECTED | CONNECTING | QR_READY | CONNECTED
let qrDataUrl = null;
let connectedPhone = null;
let connectedName = null;
let lastError = null;
let isStarting = false;

function json(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 256 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

function toJid(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `${normalized}@s.whatsapp.net`;
}

async function startSocket() {
  if (isStarting || state === "CONNECTED") return;
  isStarting = true;
  lastError = null;
  state = "CONNECTING";
  qrDataUrl = null;

  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: authState,
      logger: pino({ level: "silent" }),
      // Strictly NO media/history sync to keep RAM, CPU, and storage minimal
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      markOnlineOnConnect: false,
      printQRInTerminal: false,
      generateHighQualityLinkPreview: false,
      getMessage: async () => undefined,
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 1 });
          state = "QR_READY";
        } catch (err) {
          lastError = err?.message || "Failed generating QR image";
        }
      }

      if (connection === "open") {
        state = "CONNECTED";
        qrDataUrl = null;
        lastError = null;
        const rawId = sock?.user?.id || "";
        connectedPhone = rawId.split(":")[0].split("@")[0] || null;
        connectedName = sock?.user?.name || sock?.user?.notify || null;
        console.log("[WA-Bridge] Connected:", connectedPhone);
      }

      if (connection === "close") {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        console.log("[WA-Bridge] Closed, code:", statusCode, "reconnect:", shouldReconnect);
        state = "DISCONNECTED";
        qrDataUrl = null;
        connectedPhone = null;
        connectedName = null;
        sock = null;
        if (shouldReconnect) {
          setTimeout(() => startSocket().catch(() => {}), 3000);
        } else {
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        }
      }
    });

    // Explicitly ignore all incoming messages/media (zero download, zero disk/DB writes)
    sock.ev.on("messages.upsert", () => {});
  } catch (err) {
    lastError = err?.message || "Failed starting WhatsApp socket";
    state = "DISCONNECTED";
  } finally {
    isStarting = false;
  }
}

const server = http.createServer(async (req, res) => {
  if (SECRET) {
    const provided = Buffer.from(String(req.headers["x-wa-bridge-secret"] || ""));
    const expected = Buffer.from(SECRET);
    if (
      provided.length !== expected.length ||
      !crypto.timingSafeEqual(provided, expected)
    ) {
      return json(res, 401, { success: false, message: "Unauthorized bridge secret" });
    }
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/status") {
    return json(res, 200, {
      success: true,
      state,
      qrDataUrl,
      connectedPhone,
      connectedName,
      syncMedia: false,
      lastError,
    });
  }

  if (req.method === "POST" && url.pathname === "/connect") {
    if (state !== "CONNECTED" && state !== "QR_READY") {
      await startSocket();
    }
    return json(res, 200, {
      success: true,
      state,
      qrDataUrl,
      connectedPhone,
      connectedName,
      syncMedia: false,
    });
  }

  if (req.method === "POST" && url.pathname === "/logout") {
    try {
      if (sock) {
        await sock.logout().catch(() => {});
        sock = null;
      }
    } finally {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      state = "DISCONNECTED";
      qrDataUrl = null;
      connectedPhone = null;
      connectedName = null;
    }
    return json(res, 200, { success: true, state });
  }

  if (req.method === "POST" && url.pathname === "/send") {
    if (!sock || state !== "CONNECTED") {
      return json(res, 503, {
        success: false,
        message: "WhatsApp belum terhubung. Silakan scan QR terlebih dahulu.",
      });
    }
    const body = await readBody(req);
    const phone = String(body.phone || "").trim();
    const message = String(body.message || "").trim();
    if (!phone || !message) {
      return json(res, 400, { success: false, message: "phone dan message wajib diisi." });
    }

    try {
      const jid = toJid(phone);
      const sent = await sock.sendMessage(jid, { text: message });
      return json(res, 200, {
        success: true,
        messageId: sent?.key?.id || null,
        to: phone,
      });
    } catch (err) {
      return json(res, 500, {
        success: false,
        message: err?.message || "Gagal mengirim pesan WhatsApp.",
      });
    }
  }

  return json(res, 404, { success: false, message: "Not found" });
});

server.listen(PORT, () => {
  console.log(`[WA-Bridge] Text-only QR worker listening on :${PORT} (syncMedia=false)`);
  if (!SECRET) {
    console.warn("[WA-Bridge] WARNING: WA_BRIDGE_SECRET is not set!");
  }
  // Auto-resume existing session if auth folder already exists
  if (fs.existsSync(AUTH_DIR)) {
    startSocket().catch(() => {});
  }
});
