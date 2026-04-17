// ─── Shield Constants ────────────────────────────────────────────────────────

export const RUGCHECK_BASE   = "https://api.rugcheck.xyz/v1";
export const HELIUS_BASE     = "https://mainnet.helius-rpc.com";

// Replace with your Helius API key
export const HELIUS_API_KEY  = "YOUR_HELIUS_API_KEY";

// x402 payment config
export const X402_CONFIG = {
  recipient  : "A59AVvijPfVC62vxpWqHevgc5FEaQ6bEEmdvSdMYDebs", // Your treasury wallet
  amountUSDC : 0.01,          // $0.01 per scan
  decimals   : 6,             // USDC decimals on Solana
  mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC mint
  network    : "mainnet-beta"
};

// Free tier limits
export const FREE_TIER = {
  scansPerDay    : 10,
  freeDays       : 3,
  storageKey     : "shield_free_tier"
};

// Score thresholds
export const SCORE = {
  SAFE    : 80,   // ≥ 80  → green
  WARNING : 50,   // 50–79 → yellow
  DANGER  : 0     // < 50  → red
};

// Score weights for each check (total = 100)
export const CHECK_WEIGHTS = {
  mintAuthority  : 20,   // Renounced = full points
  freezeAuthority: 15,   // Disabled  = full points
  lpLock         : 20,   // % locked
  topHolder      : 10,   // Concentration
  devWallet      : 10,   // Dev holdings %
  honeypot       : 15,   // Sell simulation
  liquidity      : 5,    // USD liquidity
  tokenAge       : 5     // Age in days
};

// Solana address regex (base-58, 32–44 chars, not surrounded by alphanumeric)
export const SOLANA_ADDR_RE = /(?<![A-Za-z0-9])([1-9A-HJ-NP-Za-km-z]{43,44})(?![A-Za-z0-9])/g;

// Known rug/honeypot token list (extend as needed)
export const KNOWN_RUGS = new Set([
  "SRMuApVNdxXokk5GT7XD5cUUgXMBCoAz2LHeuAoKWRt", // example
]);

// Jupiter & Raydium hostnames for swap-page injection
export const SWAP_HOSTS = [
  "jup.ag",
  "raydium.io",
  "app.raydium.io"
];

// Storage keys
export const STORAGE = {
  walletAddress    : "shield_wallet",
  paymentReceipts  : "shield_receipts",
  scanCache        : "shield_cache",
  settings         : "shield_settings",
  stats            : "shield_stats",
  freeTierData     : "shield_free_tier"
};

// Cache TTL in milliseconds (30 minutes)
export const CACHE_TTL = 30 * 60 * 1000;
