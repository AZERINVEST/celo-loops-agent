import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const srcFiles = ["src/run-demo.mjs", "src/run-textile-fx.mjs"];

for (const rel of srcFiles) {
  execFileSync(process.execPath, ["--check", path.join(root, rel)], { stdio: "inherit" });
}

const proofReceipts = JSON.parse(fs.readFileSync(path.join(root, "proof-receipts.json"), "utf8"));
const fxReceipts = JSON.parse(fs.readFileSync(path.join(root, "textile-fx-receipts.json"), "utf8"));
const html = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");

if (!html.includes("celo_b37e16324f63")) {
  throw new Error("docs/index.html missing Loops ERC-8021 attribution tag");
}

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const manifest = {
  builtAt: new Date().toISOString(),
  project: "celo-loops-agent",
  network: "celo-mainnet",
  erc8004AgentId: 10211,
  attributionTag: "celo_b37e16324f63",
  altanaProofsCount: Object.keys(proofReceipts).length,
  textileFxReceiptsCount: Object.keys(fxReceipts).length,
  checkedSources: srcFiles,
};
fs.writeFileSync(path.join(root, "dist/manifest.json"), JSON.stringify(manifest, null, 2));
console.log("✅ Build succeeded -> dist/manifest.json");
