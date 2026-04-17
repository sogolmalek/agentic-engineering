// ─── Shield Background Service Worker ───────────────────────────────────────
// Handles all API calls (to avoid CORS in content scripts),
// enforces free-tier quota, and proxies scan requests.

import { scoreToken } from "../src/scoring-engine.js";
import {
  getCached, setCached,
  canScanFree, consumeFreeScan,
  getFreeTierStatus, getWallet, bumpStat, getSettings,
  addReceipt, setWallet
} from "../src/storage.js";

// ── Message router ────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  switch (msg.type) {
    case "SCAN_TOKEN":        handleScan(msg, respond);           return true;
    case "GET_QUOTA":         handleGetQuota(respond);            return true;
    case "GET_STATS":         handleGetStats(respond);            return true;
    case "OPEN_PAYMENT_PAGE": handleOpenPaymentPage(respond);     return true;
    case "PAYMENT_COMPLETE":  handlePaymentComplete(msg, respond);return true;
    // Legacy alias kept for popup compatibility
    case "OPEN_PAYMENT_TAB":  handleOpenPaymentPage(respond);     return true;
    default: respond({ error: "unknown message type" });
  }
});

// ── Scan handler ──────────────────────────────────────────────────────────────

async function handleScan(msg, respond) {
  const { mint } = msg;

  try {
    // 1. Cache hit
    const cached = await getCached(mint);
    if (cached) {
      respond({ ok: true, result: cached, fromCache: true });
      return;
    }

    // 2. Quota check
    const wallet  = await getWallet();
    const canFree = await canScanFree();

    if (!canFree && !wallet) {
      const status = await getFreeTierStatus();
      respond({
        ok: false,
        requiresPayment: true,
        requiresWallet: true,
        quota: status
      });
      return;
    }

    // 3. Consume free scan or allow paid scan
    if (canFree) {
      await consumeFreeScan();
    }

    // 4. Fetch score
    const settings = await getSettings();
    const result = await scoreToken(mint, settings.heliusApiKey);

    // 5. Cache & stats
    await setCached(mint, result);
    await bumpStat("totalScans");
    if (result.label === "danger")  await bumpStat("dangerFound");
    if (result.label === "safe")    await bumpStat("safeFound");
    if (result.label === "warning") await bumpStat("warnFound");

    respond({ ok: true, result });

  } catch (err) {
    console.error("[Shield SW] scan error:", err);
    respond({ ok: false, error: err.message });
  }
}

async function handleGetQuota(respond) {
  try {
    const status = await getFreeTierStatus();
    const wallet = await getWallet();
    respond({ ok: true, status, wallet });
  } catch (e) {
    respond({ ok: false, error: e.message });
  }
}

async function handleGetStats(respond) {
  try {
    const { getStats } = await import("../src/storage.js");
    const stats = await getStats();
    respond({ ok: true, stats });
  } catch (e) {
    respond({ ok: false, error: e.message });
  }
}

// ── Payment page ──────────────────────────────────────────────────────────────

let paymentTabId = null;

async function handleOpenPaymentPage(respond) {
  // Reuse existing tab if open
  if (paymentTabId !== null) {
    try {
      await chrome.tabs.update(paymentTabId, { active: true });
      const win = await chrome.tabs.get(paymentTabId);
      chrome.windows.update(win.windowId, { focused: true });
      respond({ ok: true, reused: true });
      return;
    } catch {
      paymentTabId = null;
    }
  }

  const tab = await chrome.tabs.create({
    url: chrome.runtime.getURL("payment/payment.html"),
    active: true
  });
  paymentTabId = tab.id;
  respond({ ok: true });
}

// Clean up tab reference when payment page is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === paymentTabId) paymentTabId = null;
});

async function handlePaymentComplete(msg, respond) {
  const { receipt } = msg;
  if (receipt) {
    await addReceipt(receipt);
    await setWallet(receipt.walletAddress);
    await bumpStat("payments");
    console.log("[Shield] Payment recorded:", receipt.signature?.slice(0, 12));
  }
  respond({ ok: true });
}

// ── Daily quota reset via alarms ───────────────────────────────────────────────

chrome.alarms.create("daily-reset", {
  periodInMinutes: 60
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "daily-reset") {
    console.log("[Shield] Hourly quota check");
  }
});

// ── Install handler ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("demo/index.html") });
  }
});

console.log("[Shield] Service worker active");
