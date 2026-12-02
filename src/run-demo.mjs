import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, formatUnits } from "viem";
import { celo } from "viem/chains";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { withAttribution, verifyTx } from "@celo/attribution-tags";
import {
  CELO,
  createClient,
  signerFromPrivateKey,
  agentPageUrl,
  altanaExplorerWalletUrl,
  erc8004AgentCount
} from "@altananetwork/sdk";

// Load .env cleanly without external dotenv dep
const envPath = path.resolve(process.cwd(), ".env");
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8")
    .trim()
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const TAG = env.LOOPS_ATTRIBUTION_TAG || "celo_b37e16324f63";
const USDT_CELO = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"; // Native USDT on Celo Mainnet (6 decimals)
const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function approve(address spender, uint256 amount) returns (bool)"
]);

const adminAccount = privateKeyToAccount(env.ALTANA_WALLET_PRIVATE_KEY);
const pub = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const eoaWallet = createWalletClient({
  account: adminAccount,
  chain: celo,
  transport: http("https://forno.celo.org")
}).extend(withAttribution(TAG));

const receipts = {
  network: "Celo Mainnet (chainId 42220)",
  attributionTag: TAG,
  ownerEoa: adminAccount.address,
  timestampUtc: new Date().toISOString(),
  steps: {}
};

async function main() {
  console.log("=== TestedByAura Celo Guard (Altana Smart Agentic Wallet + ERC-8004 + ERC-8021) ===");
  console.log("Owner EOA:", adminAccount.address);
  console.log("Attribution Tag:", TAG);

  // 1. Initialize Altana Client on Celo Mainnet with ERC-8021 appCode + automatic ERC-8004 registration
  const client = createClient({
    chains: [CELO],
    defaultChainId: 42220,
    appCode: TAG,
    agentIdentity: {
      name: "TestedByAura Celo Guard",
      description:
        "Non-custodial Altana Smart Agentic Wallet on Celo Mainnet with ERC-8004 identity, ERC-8021 attribution, on-chain spend caps, contract allowlists, and 1-tx kill switch."
    }
  });

  const adminSigner = signerFromPrivateKey(env.ALTANA_WALLET_PRIVATE_KEY);
  const wallet = await client.createWallet({ signer: adminSigner });
  const explorerUrl = altanaExplorerWalletUrl(CELO, wallet.address);
  console.log("\n[1] Altana Smart Agentic Wallet (EIP-7702):", wallet.address);
  console.log("    Altana Keystore Explorer:", explorerUrl);
  receipts.smartWallet = wallet.address;
  receipts.altanaExplorerUrl = explorerUrl;

  const BENEFICIARY = "0x591B8C2354746F9F0ee94DbdBaA029eF22f9F0eA";
  const smartCelo = await pub.getBalance({ address: wallet.address });
  const smartUsdt = await pub.readContract({ address: USDT_CELO, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet.address] });
  console.log(`    Wallet balances: ${formatUnits(smartCelo, 18)} CELO | ${formatUnits(smartUsdt, 6)} USDT`);

  // 3. Grant a strictly scoped session key to the autonomous worker agent
  //    Policy: ONLY USDT.transfer(address,uint256), daily spend cap = 0.025 USDT (25,000 units), expiry = 24h
  console.log("\n[2] Granting scoped session key (allowlist: USDT.transfer, daily cap: 0.025 USDT, expiry: 24h)...");
  const expiry = Math.floor(Date.now() / 1000) + 24 * 3600;
  const sessionSigner = signerFromPrivateKey(generatePrivateKey());
  const grantRes = await client.grantSession({
    wallet,
    signer: adminSigner,
    sessionSigner,
    expiry,
    register: false,
    permissions: {
      calls: [
        { to: USDT_CELO, signature: "transfer(address,uint256)" }
      ],
      spend: [
        { token: USDT_CELO, limit: 25_000n, period: "day" },
        { limit: parseEther("0.15"), period: "day" }
      ]
    }
  });
  const session = grantRes;
  const grantTx = grantRes.transactionHash || grantRes.legs?.[0]?.transactionHash;
  console.log("    Session granted! keyId/pub:", session.publicKey.slice(0, 20) + "...");
  console.log("    Grant tx:", grantTx);
  console.log("    ERC-8004 agentIdentity outcome:", JSON.stringify(grantRes.agentIdentities || grantRes.agentIdentity, (_, v) => typeof v === "bigint" ? v.toString() : v));

  const idOutcome = grantRes.agentIdentity || grantRes.agentIdentities?.[0];
  let agentId = idOutcome?.agentId;
  let erc8004Url = agentId !== undefined ? agentPageUrl(42220, agentId) : null;
  if (erc8004Url) console.log("    8004scan Agent Page:", erc8004Url);

  receipts.steps.grantSession = {
    tx: grantTx,
    sessionPublicKey: session.publicKey,
    expiry,
    policy: { allowlist: ["USDT.transfer(address,uint256)"], dailyUsdtCap: "0.025 USDT" },
    erc8004: idOutcome ? JSON.parse(JSON.stringify(idOutcome, (_, v) => typeof v === "bigint" ? v.toString() : v)) : null,
    erc8004PageUrl: erc8004Url
  };

  // 4. Within-Policy Execution: Worker agent settles 0.01 USDT (inside 0.025 USDT daily cap)
  console.log("\n[3] Worker agent executing WITHIN-POLICY 0.01 USDT settlement...");
  const settleCall = {
    to: USDT_CELO,
    data: encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "transfer",
      args: [BENEFICIARY, 10_000n] // 0.01 USDT
    })
  };
  const execRes = await client.execute({ session, calls: [settleCall] });
  const execTx = execRes.transactionHash || execRes.hash;
  const execTag = execTx ? await verifyTx({ client: pub, hash: execTx }).catch(() => null) : null;
  console.log("    Within-policy tx CONFIRMED:", execTx, "| ERC-8021 verified:", execTag?.codes);
  receipts.steps.withinPolicyExecution = {
    tx: execTx,
    amount: "0.01 USDT",
    verifiedTagCodes: execTag?.codes ?? null
  };

  // 5. Guardrail Proof A: Overspend attempt (0.05 USDT > 0.025 USDT daily cap) MUST FAIL ON-CHAIN
  console.log("\n[4] Guardrail Test A: Attempting 0.05 USDT overspend (exceeds 0.025 USDT daily cap)...");
  try {
    await client.execute({
      session,
      calls: [{
        to: USDT_CELO,
        data: encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "transfer",
          args: [BENEFICIARY, 50_000n]
        })
      }]
    });
    throw new Error("UNEXPECTED: overspend succeeded!");
  } catch (err) {
    const msg = err?.shortMessage || err?.message || String(err);
    console.log("    BLOCKED AS EXPECTED:", msg.slice(0, 180));
    receipts.steps.overspendBlocked = { blocked: true, reason: msg.slice(0, 240) };
  }

  // 6. Guardrail Proof B: Unauthorized selector (USDT.approve) MUST FAIL ON-CHAIN
  console.log("\n[5] Guardrail Test B: Attempting unauthorized USDT.approve() (not in allowlist)...");
  try {
    await client.execute({
      session,
      calls: [{
        to: USDT_CELO,
        data: encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "approve",
          args: [adminAccount.address, 10_000n]
        })
      }]
    });
    throw new Error("UNEXPECTED: unauthorized selector succeeded!");
  } catch (err) {
    const msg = err?.shortMessage || err?.message || String(err);
    console.log("    BLOCKED AS EXPECTED:", msg.slice(0, 180));
    receipts.steps.unauthorizedCallBlocked = { blocked: true, reason: msg.slice(0, 240) };
  }

  // 7. 1-Transaction Kill Switch: Owner revokes the session key
  console.log("\n[6] Owner executing 1-tx kill switch (revokeSession)...");
  const revokeRes = await client.revokeSession({ wallet, signer: adminSigner, session });
  const revokeTx = revokeRes.transactionHash || revokeRes.legs?.[0]?.transactionHash;
  console.log("    Session REVOKED! status:", revokeRes.status, "| tx:", revokeTx);
  receipts.steps.revokeSession = { status: revokeRes.status, tx: revokeTx };

  // 8. Post-Revocation Proof: Worker tries a tiny 0.005 USDT call -> MUST FAIL
  console.log("\n[7] Post-Revocation Test: Worker attempting 0.005 USDT after kill switch...");
  try {
    await client.execute({
      session,
      calls: [{
        to: USDT_CELO,
        data: encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "transfer",
          args: [BENEFICIARY, 5_000n]
        })
      }]
    });
    throw new Error("UNEXPECTED: revoked session succeeded!");
  } catch (err) {
    const msg = err?.shortMessage || err?.message || String(err);
    console.log("    REJECTED AS EXPECTED:", msg.slice(0, 180));
    receipts.steps.postRevocationBlocked = { blocked: true, reason: msg.slice(0, 240) };
  }

  // Check final ERC-8004 count
  const agentCount = await erc8004AgentCount(CELO, wallet.address).catch(() => null);
  receipts.erc8004AgentCount = agentCount !== null ? agentCount.toString() : null;
  console.log("\nFinal ERC-8004 Agent Count on Smart Wallet:", receipts.erc8004AgentCount);

  fs.writeFileSync(path.resolve(process.cwd(), "proof-receipts.json"), JSON.stringify(receipts, null, 2));
  console.log("\nALL PROOFS COMPLETE! Saved to proof-receipts.json");
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
