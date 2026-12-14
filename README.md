# Orbit: trustless savings circles that build private credit

**UniHack 2026 · Team_A · University of Moratuwa**
Built on **Cardano** (escrow and circle rules) and **Midnight** (private, zero-knowledge proofs of on-time payment).

✅ **Running on testnet:** a full 10-member circle ran on **Cardano Preprod**, and the receipt contract is deployed on **Midnight Preview** with a real receipt and proof. Every transaction is listed in [docs/testnet-evidence.md](docs/testnet-evidence.md).

🎥 **Demo video:** [ADD UNLISTED YOUTUBE LINK HERE]

---

## 1. Project overview

**The problem.** Rotating savings circles (known in Sri Lanka as *seettu* or *cheetu*; formally ROSCAs) are used by millions of people: every member pays a fixed amount each round, and one member takes the whole pot until everyone has had a turn. They run on personal trust, and that trust breaks:

- an organiser can delay or keep the money;
- a member can stop paying after taking the pot early;
- a person who has paid every circle on time for years still has **no record a lender will accept**.

**Our solution.** Orbit runs a savings circle under fixed rules instead of a person holding the money, and turns a member's on-time payments into a **private receipt** they can prove to a lender, without revealing their identity, amounts or history.

## 2. Key features

- **Circles with fixed rules:** ten payout slots, fixed contribution, fixed payout order, versioned terms each member accepts.
- **Escrowed rounds:** contributions are held until a round is fully paid, then the pot is released to that round's member.
- **Missed-payment rules:**
  - a member who has not yet received the pot and misses a payment: the round pauses and deposits stay held;
  - a member who already received the pot and misses a payment: a funded reserve covers the shortfall if enough remains for future rounds, otherwise the reserve must be topped up.
- **Private receipts (Midnight):** an issuer registers a one-time commitment for an eligible on-time payment; the member later proves they hold a valid receipt for a verifier's one-time request. The proof reveals nothing else.
- **Shareable status links:** a member can share a time-limited, revocable link that shows only the receipt status.
- **Accounts and safety:** email verification, password reset, TOTP two-factor authentication, an admin panel that requires 2FA, and server-side permission checks.

## 3. Target audience

- **Savers in informal circles:** office staff, families, garment and estate workers who already run seettus, often over WhatsApp.
- **Circle organisers:** keep their role without carrying the risk or blame for missing money.
- **Lenders:** microfinance companies, banks and leasing firms that want a verified way to assess people with no formal credit history.

## 4. Technical overview

| Layer | Technology | Role |
|---|---|---|
| Web app | Next.js, React, TypeScript | Member and organiser workspace, receipts, verification pages, admin |
| Accounts | Better Auth, embedded PostgreSQL (PGlite) | Sign-up, email verification, sessions, TOTP 2FA |
| Cardano | **Aiken** validator + state-token policy (`contracts/cardano`) | Escrow and circle state on Cardano Preprod: a single state output marked by a circle token, inline datum, signed member actions, round deadlines via validity intervals |
| Midnight | **Compact** contract (`contracts/midnight/orbit_receipt.compact`), compiled with proving and verification keys | `registerReceipt`: an authorised issuer adds a commitment to a Merkle tree. `proveOnTime`: a holder proves membership of their receipt for a fresh request without revealing which leaf |
| Bridge | Issuer (attester) + `scripts/preprod-check.mjs` | Checks the confirmed Cardano settlement (on-time flag, exact member credential) before issuing a Midnight commitment |
| Chain data | **Koios** (Preprod), no API key | Community-run, decentralised query API. We avoid Blockfrost, which is shutting down its Cardano APIs |
| Wallets | Any CIP-30 Cardano wallet (tested with **Eternl**) | Members link their payment credential with a signed one-time message |

**Why blockchain:** no single organiser should be able to hold or redirect the money, and the rules must be verifiable by every member.
**Why Midnight:** Cardano is public; a credit proof must not expose a member's finances or identity. Midnight's zero-knowledge proofs let a member prove "I have a valid on-time receipt" and nothing more.

**What is live and what is practice:**

| Part | Status |
|---|---|
| Cardano escrow contract | **Deployed on Preprod.** A full 10-member circle ran with real transactions: contributions, on-time and late payments, settlements, a reserve-covered miss and the final close. See [docs/testnet-evidence.md](docs/testnet-evidence.md). Script address: [`addr_test1wr2pwwxfnhc9szlcll7urzq3plgyp5jr48xryckymgq8exc3x9w68`](https://preprod.cardanoscan.io/address/addr_test1wr2pwwxfnhc9szlcll7urzq3plgyp5jr48xryckymgq8exc3x9w68) (policy id `d41738c99df0580bf8fffdc188110fd040d243a9cc3262c4da007c9b`) |
| Cardano → Midnight check | `scripts/preprod-check.mjs` verified a real on-time settlement as **eligible**, and a late payment and a reserve-covered miss as **not eligible** |
| Midnight receipt contract | **Deployed on Midnight Preview** at `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19` from headless Node scripts (no browser wallet). Transaction hashes: deploy `0fe4ea4fa96b1f522f8b167b1ffb313992b9fcf3897852a24bb90307bfd17d7b` (block 531026); `registerReceipt` for the eligible on-time Cardano payment `f906f06091a4a17684e87e5406eab6c1bc2470a5b6c2e7aeab13d6e732739734` (block 531031); `proveOnTime` for a fresh verifier request `76422bcfee4c7b7196131322897481e4adda5e5ef58d04a18de6ce906df32327` (block 531035). The app's `/verify/midnight` page reads the result from the contract without any wallet. The proof shows **one on-time payment**, not a member's full payment history (a history proof is the next version). See [contracts/midnight/README.md](contracts/midnight/README.md). |
| Web app | Runs circles in **practice mode** (simulated ledger) so judges can try every rule in minutes without funding wallets. The website does not send real transactions; the real Preprod transactions were sent by the scripts in [onchain/](onchain/README.md). |

**Why some payments are flagged late:** in the Preprod run, members' payments queue one at a time through the circle's single contract output, so the last payers in a round (members 07–10 in round 1) waited for earlier blocks and missed the 7-minute window. They did not choose to pay late. The validator correctly flagged them late.

## 5. Viability and sustainability

- **Who pays:** lenders pay per verified proof; circle members pay a small fee per pot for a guaranteed circle; later, employers can offer Orbit circles as a staff savings benefit.
- **Adoption path:** (1) workplace and campus circles that already run on WhatsApp; (2) a pilot with one microfinance partner that accepts Orbit receipts; (3) community organisers moving existing circles onto Orbit.
- **Proven demand:** digital savings-circle apps already serve millions of users elsewhere, and lending-circle programmes have shown that circle payments can build credit. Orbit combines both, without a middleman and with privacy.
- **Regulation:** production use would run on an LKR stablecoin or a licensed payment partner, never a speculative token.

## What is live, what is practice, what is roadmap

| Part | Status at submission |
|---|---|
| Cardano circle contract | **Live on Preprod.** A full 10-member circle was run from headless scripts ([onchain/](onchain/README.md)); evidence in [docs/testnet-evidence.md](docs/testnet-evidence.md). |
| Cardano → Midnight eligibility check | **Live, run from the command line** (`scripts/preprod-check.mjs`, Koios Preprod). Checked on real transactions: an on-time payment is eligible; late and reserve-covered payments are not. |
| Midnight receipt contract | **Live on Preview.** Deploy, `registerReceipt` and `proveOnTime` ran from headless Node scripts with a local proof server. |
| `/verify/midnight` page | **Live, read-only.** It reads the result of a proof from the Preview contract. It does not yet issue its own expiring challenge. |
| Website circles, payments and receipt share links | **Practice mode.** Simulated ledger, clearly labelled; the website sends no real transactions. |
| Hosting | **Runs locally** (`npm start`, http://127.0.0.1:3000). There is no public hosted site yet. |
| Roadmap | Public HTTPS hosting with managed PostgreSQL and real email delivery; verifier challenges tied to a session that expire and can be used once; issuance records that make a retry unable to issue a second receipt; issuing receipts from the website instead of scripts. |

The issuer (attester) is the trusted link between the chains: it checks the Cardano settlement off-chain before registering a Midnight commitment. A trustless bridge is on the roadmap.

## Known limitation and next version

In this testnet version, if a member who has **not yet** received the pot never pays, settlement waits for them: the circle stays paused and its funds stay locked. Their own earlier contributions are locked too, which discourages it, but a determined non-payer could freeze the circle.

**Version 2** (branch `v2-exit`, with Aiken tests) adds an exit: after the payment deadline, grace period and an abort window, anyone can close a round that cannot settle. Every contribution paid for that round is refunded, the funder recovers the remaining reserve and bond, the marker token is burned, and the non-payer is recorded as defaulted.

The original branch contains an alternative design where a circle can never get stuck (4-member Preprod run, independently reviewed, no critical issues). It is not the submitted version.

**Further roadmap:** a member who misses before their turn has the amount deducted from their own payout instead of pausing the circle; early payout slots are earned through a proven Midnight record; mobile app in Sinhala and Tamil; more credit sources (shop credit, rent, welfare societies) feeding one private credit passport.

## 6. Setup instructions

**Requirements:** Node.js **22.16 or later**. Windows, macOS or Linux.

```bash
npm ci
npm start
```

Open **http://127.0.0.1:3000** and keep the terminal open. The app starts with an embedded PostgreSQL database, so no separate database is needed. Data persists in `.orbit` between runs.

**Try the member flow**

1. Click **Sign up** and use a fictional address such as `member@example.test`.
2. In a second terminal in the same folder, run `npm run inbox`, open the latest verification link, and log in.
3. On **Dashboard**, accept the demo terms. Open a practice scenario or create a draft circle with ten payout slots.
4. In **A round is waiting**, simulate Member 09's contribution and settle round nine. In **The reserve covers a miss**, settle and check the remaining reserve. In **The reserve needs a top-up**, add 5 tADA before settlement.
5. In **Receipts**, share a link for a settled on-time payment, verify it in a separate tab, and revoke it.

**Run the checks**

```bash
npm test
npm run typecheck
npm run build
```

**Contracts**

- Cardano: `cd contracts/cardano && aiken check && aiken build` (Aiken v1.1.24).
- Midnight: compiled output is included in `contracts/midnight/generated`. To recompile: `cd contracts/midnight && compact compile +0.36.1 orbit_receipt.compact generated` (Compact toolchain 0.36.1, Linux or WSL). The deploy, register and prove scripts are described in [contracts/midnight/README.md](contracts/midnight/README.md).

Admin setup and optional configuration are described in `docs/` and `.env.example`. To make `/verify/midnight` check live requests, copy `.env.example` to `.env.local` (or set `ORBIT_MIDNIGHT_PREVIEW_CONTRACT` yourself; the deployed address is in `.env.example`) before `npm start`.

**Re-run the on-chain demo (optional):** see [onchain/README.md](onchain/README.md). It needs Node.js, Preprod test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), and no API keys (Koios).

## 7. Demo video

🎥 [ADD UNLISTED YOUTUBE LINK HERE]

## License

Apache 2.0. See [LICENSE](LICENSE).
