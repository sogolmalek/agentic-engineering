// ─── Shield Payment Page ─────────────────────────────────────────────────────
// Runs in a proper browser window (not a service worker) so Phantom injects
// window.phantom.  Builds a real USDC SPL token transfer, signs via Phantom,
// then posts the signed receipt back to the Shield service worker.

import {
  Connection,
  PublicKey,
  Transaction
} from "@solana/web3.js";

import {
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID
} from "@solana/spl-token";

// ── Config (kept in sync with src/constants.js) ──────────────────────────────
const USDC_MINT       = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const RECIPIENT       = new PublicKey("A59AVvijPfVC62vxpWqHevgc5FEaQ6bEEmdvSdMYDebs");
const AMOUNT_MICRO    = 10_000; // $0.01 at 6 decimals
const RPC_ENDPOINT    = "https://api.mainnet-beta.solana.com";

// ── DOM refs ─────────────────────────────────────────────────────────────────
const connectBtn  = document.getElementById("connectBtn");
const cancelBtn   = document.getElementById("cancelBtn");
const btnLabel    = document.getElementById("btnLabel");
const statusEl    = document.getElementById("status");
const receiptEl   = document.getElementById("receipt");
const receiptTx   = document.getElementById("receiptTx");
const solscanLink = document.getElementById("solscanLink");

// ── State ─────────────────────────────────────────────────────────────────────
let step = "idle"; // idle → connecting → confirming → signing → done | error

// ── UI helpers ────────────────────────────────────────────────────────────────
function setStatus(msg, type = "info") {
  statusEl.textContent  = msg;
  statusEl.className    = `status visible status--${type}`;
}
function setBtnLoading(label) {
  btnLabel.innerHTML    = `<span class="spinner"></span>${label}`;
  connectBtn.disabled   = true;
}
function setBtnIdle(label) {
  btnLabel.innerHTML    = label;
  connectBtn.disabled   = false;
}

// ── Phantom detection ─────────────────────────────────────────────────────────
function getProvider() {
  const p = window?.phantom?.solana ?? window?.solana;
  if (!p?.isPhantom) return null;
  return p;
}

function waitForPhantom(timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    if (getProvider()) return resolve(getProvider());
    let elapsed = 0;
    const interval = setInterval(() => {
      elapsed += 100;
      const p = getProvider();
      if (p) { clearInterval(interval); resolve(p); }
      if (elapsed >= timeoutMs) {
        clearInterval(interval);
        reject(new Error("Phantom not detected. Please install Phantom and reload."));
      }
    }, 100);
  });
}

// ── Core flow ─────────────────────────────────────────────────────────────────
async function pay() {
  if (step !== "idle" && step !== "error") return;
  step = "connecting";

  try {
    // 1. Get Phantom provider
    setBtnLoading("Looking for Phantom…");
    const provider = await waitForPhantom();

    // 2. Connect / get public key
    step = "confirming";
    setBtnLoading("Connecting wallet…");
    setStatus("Approve the connection in Phantom…", "info");

    const { publicKey } = await provider.connect();
    const sender = publicKey;
    setStatus(`Connected: ${sender.toString().slice(0, 8)}…${sender.toString().slice(-6)}`, "info");

    // 3. Build the USDC transfer transaction
    step = "signing";
    setBtnLoading("Building transaction…");
    setStatus("Fetching blockhash…", "info");

    const connection = new Connection(RPC_ENDPOINT, "confirmed");
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");

    // Derive ATAs for sender & recipient
    const senderATA    = await getAssociatedTokenAddress(USDC_MINT, sender);
    const recipientATA = await getAssociatedTokenAddress(USDC_MINT, RECIPIENT);

    const tx = new Transaction({ recentBlockhash: blockhash, feePayer: sender });

    // Create recipient ATA if it doesn't exist yet
    const recipientAcctInfo = await connection.getAccountInfo(recipientATA);
    if (!recipientAcctInfo) {
      tx.add(
        createAssociatedTokenAccountInstruction(
          sender,        // payer
          recipientATA,  // ata
          RECIPIENT,     // owner
          USDC_MINT,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID
        )
      );
    }

    // SPL transfer instruction
    tx.add(
      createTransferInstruction(
        senderATA,    // from
        recipientATA, // to
        sender,       // authority
        AMOUNT_MICRO, // amount in lamports (USDC micro-units)
        [],           // multi-signers
        TOKEN_PROGRAM_ID
      )
    );

    // 4. Send via Phantom (Phantom signs + broadcasts)
    setBtnLoading("Approve in Phantom…");
    setStatus("Please approve the $0.01 USDC transaction in Phantom…", "info");

    const { signature } = await provider.signAndSendTransaction(tx);
    setBtnLoading("Confirming…");
    setStatus("Waiting for on-chain confirmation…", "info");

    // 5. Confirm
    await connection.confirmTransaction({
      blockhash,
      lastValidBlockHeight,
      signature
    }, "confirmed");

    step = "done";

    // 6. Store receipt + notify service worker
    const receipt = {
      signature,
      walletAddress : sender.toString(),
      amount        : 0.01,
      currency      : "USDC",
      ts            : Date.now()
    };

    await chrome.storage.local.get("shield_receipts", (data) => {
      const list = data.shield_receipts ?? [];
      list.unshift(receipt);
      chrome.storage.local.set({ shield_receipts: list.slice(0, 200) });
    });

    await chrome.storage.local.set({ shield_wallet: sender.toString() });
    chrome.runtime.sendMessage({ type: "PAYMENT_COMPLETE", receipt });

    // 7. Update UI
    setBtnIdle("Payment Complete ✓");
    connectBtn.style.background = "linear-gradient(135deg,#00c96b,#00ff88)";
    connectBtn.style.color      = "#000";
    setStatus("Payment confirmed on-chain!", "success");

    receiptTx.textContent    = signature;
    solscanLink.href         = `https://solscan.io/tx/${signature}`;
    receiptEl.classList.add("visible");

    // Auto-close after 3 s
    setTimeout(() => window.close(), 3000);

  } catch (err) {
    step = "error";
    console.error("[Shield Payment]", err);

    const friendlyMsg =
      err.message.includes("rejected") || err.message.includes("cancelled")
        ? "Transaction cancelled by user."
        : err.message.includes("insufficient")
        ? "Insufficient USDC balance. You need at least $0.01 USDC."
        : err.message.includes("Phantom not detected")
        ? "Phantom wallet not found. Please install it and reload."
        : `Error: ${err.message}`;

    setStatus(friendlyMsg, "error");
    setBtnIdle("Try Again");
    connectBtn.disabled = false;
  }
}

// ── Wiring ────────────────────────────────────────────────────────────────────
connectBtn.addEventListener("click", pay);
cancelBtn.addEventListener("click",  () => window.close());

// Show "Install Phantom" message on load if not detected after a short wait
window.addEventListener("load", async () => {
  try {
    await waitForPhantom(1500);
    // Phantom is here — good
  } catch {
    setStatus("Phantom not detected. Install Phantom, then reload this page.", "error");
    setBtnIdle("Reload");
    connectBtn.onclick = () => window.location.reload();
  }
});
