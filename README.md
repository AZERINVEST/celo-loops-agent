# TestedByAura Celo Guard — Autonomous Stablecoin Corridor & Smart Agentic Wallet

Built on **Celo Mainnet (`chainId: 42220`)** for **Loops House × Celo: Agents Open for Business**.

**Tracks entered (2-track combo):**
1. **Altana Smart Agentic Wallets** — Non-custodial EIP-7702 Altana Smart Agentic Wallet with on-chain spend caps, contract/selector allowlists, automatic expiry, ERC-8004 identity, and 1-transaction kill switch.
2. **Stablecoin Corridors (Textile FX)** — Live on-chain RFQ conversions between `USD₮` and local currency stablecoins (`wBRL`) on Celo Mainnet, with every transaction tagged via ERC-8021.

---

## Named User & Real Job Done
- **Named User:** Rahman Huseynov (`@TestedByAura`, Baku, Azerbaijan — independent AI/Web3 builder & creator).
- **Real Job Done:** An autonomous treasury & payout agent that holds `USD₮` in a non-custodial Altana Smart Wallet, pays small international settlements and converts `USD₮ ↔ wBRL` over Textile FX on Celo Mainnet, while enforcing strict on-chain spending limits (`0.025 USD₮/day` cap + `USDT.transfer` allowlist) so a misbehaving agent can never drain the owner's treasury or invoke unauthorized contracts — and can be cut off in one transaction (`revokeSession`).

---

## Live On-Chain Identity & Attribution (Celo Mainnet `42220`)
- **Attribution Tag (ERC-8021):** `celo_b37e16324f63` (verified on-chain via `@celo/attribution-tags` `verifyTx`)
- **Primary Agent Smart Wallet (Altana EIP-7702):** `0x8e42133f6be7a27D94856B003ac7FafAaf7004E4`
  - Altana KeyStore Explorer: https://explorer.altana.network/account/0x8e42133f6be7a27D94856B003ac7FafAaf7004E4
- **ERC-8004 Agent Identity:** **Agent `#10211`**
  - 8004scan Profile: https://8004scan.io/agents/celo/10211

---

## Track 1 Proof: Altana Smart Agentic Wallet (`src/run-demo.mjs` · `proof-receipts.json`)
All 5 on-chain security proofs were executed live on Celo Mainnet:

| Step | Action | On-Chain Result / Tx Hash |
| --- | --- | --- |
| 1 | **Grant Scoped Session Key** (`USDT.transfer` only, `0.025 USD₮/day` cap, 24h expiry) | [`0x57a3fb55...fdaa6f`](https://celoscan.io/tx/0x57a3fb55e1a9ea6185afbdb2e5a814150373a059c8b6151396f3b017e0fdaa6f) |
| 2 | **Within-Policy `0.01 USD₮` Settlement** (worker session key) | [`0xaf3d0e5c...d69fe6`](https://celoscan.io/tx/0xaf3d0e5c155604a0bda8ef5c7ff7348bfdadb735f654bad925e482cd8dd69fe6) · ERC-8021: `["altana", "celo_b37e16324f63"]` |
| 3 | **Overspend Attempt (`0.05 USD₮ > 0.025 USD₮` cap)** | **BLOCKED ON-CHAIN:** `This session key's spending limit does not cover this in USD₮.` |
| 4 | **Unauthorized Selector (`USDT.approve`)** | **BLOCKED ON-CHAIN:** `This session key is not allowed to make this call.` |
| 5 | **1-Tx Kill Switch (`revokeSession`)** | [`0x6e05b720...e808fc`](https://celoscan.io/tx/0x6e05b720ecac66eb09e94bf9dc721ea8657d212aa0f56c50b380555b28e808fc) · Post-revocation `0.005 USD₮` call immediately rejected (`Key hash ... is unknown`) |

---

## Track 2 Proof: Stablecoin Corridors — Textile FX (`src/run-textile-fx.mjs` · `textile-fx-receipts.json`)
Two live on-chain RFQ conversions (`USD₮ → wBRL` and `wBRL → USD₮`) executed on Celo Mainnet with verified ERC-8021 attribution (`["celo_b37e16324f63"]`):

| Leg | Corridor | Amount | On-Chain Swap Tx (Celo Mainnet) | ERC-8021 Verified |
| --- | --- | --- | --- | --- |
| 1 | `USD₮ → wBRL` | `1.05 USD₮ → 5.8622 wBRL` | [`0x3a3dcbb4...3ecdf3`](https://celoscan.io/tx/0x3a3dcbb401943cc87ccc497e370aae8eb4103a75c226156e0368a2b4af3ecdf3) | `["celo_b37e16324f63"]` |
| 2 | `wBRL → USD₮` | `5.8622 wBRL → 1.0483 USD₮` | [`0x05d5ce68...52907a`](https://celoscan.io/tx/0x05d5ce68c13e055ccd84c26acc023241322fe4e50156bef23a7555841b52907a) | `["celo_b37e16324f63"]` |

---

## Altana Product Review / Actionable SDK Bug Report
During live Celo Mainnet deployment with `@altananetwork/sdk`, we hit and documented a concrete edge case:
- **EIP-7702 non-zero nonce EOA failure:** Calling `client.grantSession` on an EOA that had already sent 1 prior transaction (`nonce = 1`, e.g., after an earlier ERC-8004 registration) failed at `wallet_sendPreparedCalls` with `invalid auth item nonce, expected 1, got 0`. Switching to a fresh `nonce = 0` EOA (`0x8e42...04E4`) resolved the issue immediately and auto-registered ERC-8004 `#10211`. Recommendation: fetch the live account nonce via `eth_getTransactionCount` when building the EIP-7702 authorization tuple.

---

## Reproducing Locally
```bash
npm install
# Configure .env (never commit secrets):
# ALTANA_WALLET_PRIVATE_KEY=0x...
# TEXTILE_API_KEY=tx_live_...
# LOOPS_ATTRIBUTION_TAG=celo_b37e16324f63

npm run build                # Build static bundle
npm test                     # Run 5/5 automated guardrail & flow tests
node src/run-demo.mjs        # Altana Smart Wallet + guardrails + kill switch
node src/run-textile-fx.mjs  # Textile FX USDT <-> wBRL corridor swaps (ERC-8021 tagged)
```
