import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits } from "viem";
import { celo } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { withAttribution, verifyTx } from "@celo/attribution-tags";

const env = Object.fromEntries(
  fs.readFileSync(path.resolve(process.cwd(), ".env"), "utf8")
    .trim().split("\n").filter((l) => l && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);

const TAG = env.LOOPS_ATTRIBUTION_TAG || "celo_b37e16324f63";
const USDT = "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e"; // 6 dec
const WBRL = "0xd76f5faf6888e24d9f04bf92a0c8b921fe4390e0"; // 18 dec
const RABBY = "0x591B8C2354746F9F0ee94DbdBaA029eF22f9F0eA";
const ERC20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)"
]);

const account = privateKeyToAccount(env.ALTANA_WALLET_PRIVATE_KEY);
const pub = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const wallet = createWalletClient({
  account, chain: celo, transport: http("https://forno.celo.org")
}).extend(withAttribution(TAG));

async function rfqSwap(label, sellToken, buyToken, sellAmount) {
  console.log(`\n[${label}] Requesting Textile FX firm quote (${sellAmount})...`);
  const r = await fetch("https://api.textilecredit.com/v2/rfq/request", {
    method: "POST",
    headers: { "Authorization": "Bearer " + env.TEXTILE_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ chainId: 42220, sellToken, buyToken, sellAmount: String(sellAmount), taker: account.address })
  });
  const j = await r.json();
  if (!r.ok || j.data?.status !== "quoted") {
    throw new Error(`${label} quote failed (${r.status}): ${JSON.stringify(j)}`);
  }
  const { rfqId, quote, transactions } = j.data;
  console.log(`    rfqId: ${rfqId} | sellAmount: ${quote.sellAmount} | buyAmount: ${quote.buyAmount} | fee: ${quote.feeAmount}`);

  let approvalTx = null;
  if (transactions?.approval) {
    approvalTx = await wallet.sendTransaction({
      to: transactions.approval.to,
      data: transactions.approval.data,
      value: BigInt(transactions.approval.value || "0")
    });
    const apRcpt = await pub.waitForTransactionReceipt({ hash: approvalTx });
    console.log(`    approval tx: ${approvalTx} (${apRcpt.status})`);
  }

  const swapTx = await wallet.sendTransaction({
    to: transactions.swap.to,
    data: transactions.swap.data,
    value: BigInt(transactions.swap.value || "0")
  });
  const swapRcpt = await pub.waitForTransactionReceipt({ hash: swapTx });
  const tagCheck = await verifyTx({ client: pub, hash: swapTx }).catch(() => null);
  console.log(`    SWAP CONFIRMED: ${swapTx} (${swapRcpt.status}) | ERC-8021 verified:`, tagCheck?.codes);
  if (swapRcpt.status !== "success") throw new Error(`${label} swap reverted`);

  return {
    rfqId,
    sellToken,
    buyToken,
    sellAmount: quote.sellAmount,
    buyAmount: quote.buyAmount,
    feeAmount: quote.feeAmount,
    approvalTx,
    swapTx,
    verifiedTagCodes: tagCheck?.codes ?? null
  };
}

async function main() {
  console.log("=== TestedByAura Stablecoin Corridors (Textile FX on Celo Mainnet) ===");
  console.log("Taker Wallet:", account.address, "| Attribution Tag:", TAG);

  const usdtBefore = await pub.readContract({ address: USDT, abi: ERC20, functionName: "balanceOf", args: [account.address] });
  console.log("USDT before:", formatUnits(usdtBefore, 6));

  // Leg 1: 1.05 USDT -> wBRL
  const leg1 = await rfqSwap("LEG 1: USDT -> wBRL", USDT, WBRL, "1050000");

  // Read exact wBRL received
  const wbrlBal = await pub.readContract({ address: WBRL, abi: ERC20, functionName: "balanceOf", args: [account.address] });
  console.log("wBRL received:", formatUnits(wbrlBal, 18));

  // Leg 2: wBRL -> USDT (return corridor)
  let leg2 = null;
  try {
    leg2 = await rfqSwap("LEG 2: wBRL -> USDT", WBRL, USDT, wbrlBal.toString());
  } catch (e) {
    console.log("Leg 2 note (holding wBRL or below floor):", e.message.slice(0, 200));
  }

  // Sweep recovered USDT (keep 0.05 USDT on agent wallet) back to user's Rabby
  const usdtAfter = await pub.readContract({ address: USDT, abi: ERC20, functionName: "balanceOf", args: [account.address] });
  console.log("USDT after:", formatUnits(usdtAfter, 6));
  let sweepTx = null;
  if (usdtAfter > 100_000n) {
    const sweepAmt = usdtAfter - 50_000n;
    sweepTx = await wallet.writeContract({
      address: USDT, abi: ERC20, functionName: "transfer", args: [RABBY, sweepAmt]
    });
    await pub.waitForTransactionReceipt({ hash: sweepTx });
    console.log(`Swept ${formatUnits(sweepAmt, 6)} USDT back to ${RABBY}: ${sweepTx}`);
  }

  const out = {
    network: "Celo Mainnet (chainId 42220)",
    attributionTag: TAG,
    takerWallet: account.address,
    timestampUtc: new Date().toISOString(),
    leg1_usdt_to_wbrl: leg1,
    leg2_wbrl_to_usdt: leg2,
    sweepBackToOwnerTx: sweepTx
  };
  fs.writeFileSync(path.resolve(process.cwd(), "textile-fx-receipts.json"), JSON.stringify(out, null, 2));
  console.log("\nTEXTILE FX COMPLETE! Saved to textile-fx-receipts.json");
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
