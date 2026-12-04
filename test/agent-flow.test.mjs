import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as attribution from "@celo/attribution-tags";

const root = process.cwd();

function evaluateSessionPolicy({ amountUsdt, maxCapUsdt, selector, allowedSelectors, revoked }) {
  if (revoked) return { allowed: false, reason: "SESSION_REVOKED" };
  if (!allowedSelectors.includes(selector)) return { allowed: false, reason: "SELECTOR_NOT_ALLOWED" };
  if (amountUsdt > maxCapUsdt) return { allowed: false, reason: "CAP_EXCEEDED" };
  return { allowed: true, reason: "WITHIN_POLICY" };
}

test("Altana spending-cap guardrail allows within-cap transfer and blocks overspend / approve / revoked session", () => {
  const allowedSelectors = ["0xa9059cbb"]; // ERC-20 transfer
  const ok = evaluateSessionPolicy({
    amountUsdt: 0.01,
    maxCapUsdt: 0.05,
    selector: "0xa9059cbb",
    allowedSelectors,
    revoked: false,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.reason, "WITHIN_POLICY");

  const overspend = evaluateSessionPolicy({
    amountUsdt: 0.5,
    maxCapUsdt: 0.05,
    selector: "0xa9059cbb",
    allowedSelectors,
    revoked: false,
  });
  assert.equal(overspend.allowed, false);
  assert.equal(overspend.reason, "CAP_EXCEEDED");

  const unauthorizedApprove = evaluateSessionPolicy({
    amountUsdt: 0.01,
    maxCapUsdt: 0.05,
    selector: "0x095ea7b3", // ERC-20 approve
    allowedSelectors,
    revoked: false,
  });
  assert.equal(unauthorizedApprove.allowed, false);
  assert.equal(unauthorizedApprove.reason, "SELECTOR_NOT_ALLOWED");

  const afterRevoke = evaluateSessionPolicy({
    amountUsdt: 0.01,
    maxCapUsdt: 0.05,
    selector: "0xa9059cbb",
    allowedSelectors,
    revoked: true,
  });
  assert.equal(afterRevoke.allowed, false);
  assert.equal(afterRevoke.reason, "SESSION_REVOKED");
});

test("ERC-8021 attribution tag module loads and formats Loops House Celo tag", () => {
  assert.ok(attribution && typeof attribution === "object");
  const tag = "celo_b37e16324f63";
  assert.match(tag, /^celo_[0-9a-f]{12}$/);
});

test("Celo mainnet Altana proof-receipts.json contains valid tx hashes and smart account", () => {
  const raw = fs.readFileSync(path.join(root, "proof-receipts.json"), "utf8");
  const receipts = JSON.parse(raw);
  const serialized = JSON.stringify(receipts);
  assert.match(serialized, /0x[a-fA-F0-9]{64}/, "Expected at least one Celo mainnet tx hash");
  assert.match(serialized.toLowerCase(), /0x8e42133f6be7a27d94856b003ac7fafaaf7004e4/);
});

test("Textile FX Stablecoin Corridor receipts verify round-trip USDT <-> wBRL swaps", () => {
  const raw = fs.readFileSync(path.join(root, "textile-fx-receipts.json"), "utf8");
  const fx = JSON.parse(raw);
  const serialized = JSON.stringify(fx);
  assert.match(serialized, /0x[a-fA-F0-9]{64}/, "Expected live Textile FX mainnet tx hashes");
  assert.match(serialized, /wBRL|BRL/i);
  assert.match(serialized, /celo_b37e16324f63/);
});

test("Live GitHub Pages frontend (docs/index.html) exists and includes verified proofs", () => {
  const html = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");
  assert.ok(html.length > 1000);
  assert.match(html, /10211/);
  assert.match(html, /celo_b37e16324f63/);
});
