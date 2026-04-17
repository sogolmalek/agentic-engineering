// ─── Shield Build Script ─────────────────────────────────────────────────────
// Bundles ES modules into MV3-compatible single files.
//
//   node build.js          # Production build → dist/
//   node build.js --watch  # Watch mode for development
//
// Output layout:
//   dist/
//     manifest.json           (rewritten to point at bundled paths)
//     content.js              (IIFE bundle — content scripts can't use ESM)
//     service-worker.js       (ESM bundle — MV3 SW supports type:module)
//     popup/popup.{html,js,css}
//     content.css
//     icons/*
//     demo/index.html
//
import * as esbuild from "esbuild";
import { promises as fs } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(".");
const DIST = path.resolve("dist");
const watch = process.argv.includes("--watch");

// ── Helpers ──────────────────────────────────────────────────────────────────

async function clean() {
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });
}

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to,   entry.name);
    if (entry.isDirectory()) await copyDir(src, dst);
    else                     await fs.copyFile(src, dst);
  }
}

async function copyFile(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.copyFile(from, to);
}

// ── 1. Patched manifest ─────────────────────────────────────────────────────

async function writeManifest() {
  const raw = JSON.parse(await fs.readFile(path.join(ROOT, "manifest.json"), "utf8"));

  // Repoint to bundled output
  raw.background.service_worker = "service-worker.js";
  raw.content_scripts[0].js     = ["content.js"];
  raw.content_scripts[0].css    = ["content.css"];
  delete raw.background.type;     // bundled SW is IIFE, not module

  // Patch web_accessible_resources to use bundled paths
  if (raw.web_accessible_resources) {
    for (const r of raw.web_accessible_resources) {
      r.resources = r.resources.map(p =>
        p.replace("content/content.css", "content.css")
      );
    }
  }

  await fs.writeFile(
    path.join(DIST, "manifest.json"),
    JSON.stringify(raw, null, 2)
  );
}

// ── 2. Bundle JS entry-points ───────────────────────────────────────────────

const sharedOpts = {
  bundle      : true,
  minify      : !watch,
  sourcemap   : watch ? "inline" : false,
  target      : ["chrome112"],
  legalComments: "none",
  define      : { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") }
};

const builds = [
  // Content script — IIFE (content scripts run in isolated worlds, no ESM)
  {
    entryPoints: ["content/content.js"],
    outfile    : path.join(DIST, "content.js"),
    format     : "iife"
  },
  // Service worker — IIFE for max compatibility, no top-level imports
  {
    entryPoints: ["background/service-worker.js"],
    outfile    : path.join(DIST, "service-worker.js"),
    format     : "iife"
  },
  // Popup — IIFE bundle (popup HTML loads it as a regular script)
  {
    entryPoints: ["popup/popup.js"],
    outfile    : path.join(DIST, "popup/popup.js"),
    format     : "iife"
  },
  // Payment page — bundles @solana/web3.js + @solana/spl-token
  {
    entryPoints: ["payment/payment.js"],
    outfile    : path.join(DIST, "payment/payment.js"),
    format     : "iife"
  }
];

async function bundleAll() {
  for (const b of builds) {
    const opts = { ...sharedOpts, ...b };
    if (watch) {
      const ctx = await esbuild.context(opts);
      await ctx.watch();
      console.log(`👀 watching ${b.entryPoints[0]}`);
    } else {
      await esbuild.build(opts);
      console.log(`✓ ${b.entryPoints[0]} → ${path.relative(ROOT, b.outfile)}`);
    }
  }
}

// ── 3. Copy static assets ───────────────────────────────────────────────────

async function copyAssets() {
  // Popup HTML + CSS (rewrite script src to bundled file)
  let popupHtml = await fs.readFile(path.join(ROOT, "popup/popup.html"), "utf8");
  popupHtml = popupHtml.replace(
    `<script src="popup.js" type="module"></script>`,
    `<script src="popup.js"></script>`
  );
  await fs.writeFile(path.join(DIST, "popup/popup.html"), popupHtml);
  await copyFile("popup/popup.css", path.join(DIST, "popup/popup.css"));

  // Content CSS
  await copyFile("content/content.css", path.join(DIST, "content.css"));

  // Icons (and PNGs if present)
  await copyDir("icons", path.join(DIST, "icons"));

  // Demo page (standalone, no bundling needed)
  await copyDir("demo", path.join(DIST, "demo"));

  // Payment page HTML
  let payHtml = await fs.readFile(path.join(ROOT, "payment/payment.html"), "utf8");
  payHtml = payHtml.replace(`<script src="payment.js"></script>`,
    `<script src="payment.js"></script>`);
  await fs.mkdir(path.join(DIST, "payment"), { recursive: true });
  await fs.writeFile(path.join(DIST, "payment/payment.html"), payHtml);

  console.log("✓ assets copied");
}

// ── Entry ────────────────────────────────────────────────────────────────────

(async () => {
  console.log(`\n🛡  Shield build ${watch ? "(watch)" : "(production)"}\n`);
  const t0 = Date.now();
  await clean();
  await writeManifest();
  await bundleAll();
  await copyAssets();
  console.log(`\n✓ done in ${Date.now() - t0}ms — load /dist/ in chrome://extensions\n`);
  if (!watch) process.exit(0);
})().catch(err => {
  console.error("✕ build failed:", err);
  process.exit(1);
});
