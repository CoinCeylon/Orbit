# Orbit Original: savings circles that can never get stuck, and build private credit

> **Branch `original`.** This is a redesigned version of Orbit. The judged submission on `main` is unchanged; its contracts and evidence are untouched. What changed and why: [docs/ORIGINAL-DESIGN.md](docs/ORIGINAL-DESIGN.md).

**UniHack 2026 · Team_A · University of Moratuwa**
Built on **Cardano** (escrow and circle rules) and **Midnight** (private, zero-knowledge proofs of on-time payment).

✅ **Running on testnet:** a 4-member Orbit Original circle ran on **Cardano Preprod** through every missed-payment case (a debt before a turn, a default after a turn, the debt deducted at the debtor's own turn) and closed with every deposit returned. It connects to the receipt contract already deployed on **Midnight Preview**. Every transaction, with one plain-English line on what it proves: [docs/testnet-evidence-original.md](docs/testnet-evidence-original.md).

🔟 **Full-size run:** a 10-member Orbit Original circle (5 tADA contribution, 50 tADA pot) was also run on Cardano Preprod from separate wallets. Its evidence, with a summary at the top saying exactly how many rounds completed and which rules were shown at full size: [docs/testnet-evidence-original-10.md](docs/testnet-evidence-original-10.md).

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
- **Deposits and a protection pool:** every member locks a deposit equal to one contribution; the organiser seeds a protection pool of two contributions, and 1% of every pot is added to it.
- **Rounds that always settle:** after the deadline plus a grace period, **anyone** can settle the round, whoever did or did not pay. No circle can get stuck.
- **Missed-payment rules:**
  - miss **before** your turn: your deposit (then the pool) covers it, a debt is recorded, and it is deducted from your own payout (refilling your deposit). The recipient still gets the full pot;
  - miss **after** your turn: your deposit, then the pool, covers it and you are marked **defaulted**;
  - deposit and pool both empty: the recipient gets a reduced pot, the shortfall is recorded, and the circle continues.
- **Nothing locked forever:** the final close (anyone can submit it) returns every remaining deposit to its member and the pool to the organiser, and burns the circle token. A circle that never fills can be cancelled the same way after its join deadline.
- **Earned early turns:** payout slots before the halfway point need a verified on-time receipt. On chain, the organiser signs the payout order; the app checks the receipt before offering an early slot.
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
| Cardano | **Aiken** validator + state-token policy (`contracts/cardano`, 65 checks). The earlier contract is kept unchanged in `contracts/cardano-v0` | One state output marked by a circle token, inline datum, exact-value accounting, signed member actions, deadlines via validity intervals; actions Join, Contribute, Settle, Close |
| Midnight | **Compact** contract (`contracts/midnight/orbit_receipt.compact`), compiled with proving and verification keys | `registerReceipt`: an authorised issuer adds a commitment to a Merkle tree. `proveOnTime`: a holder proves membership of their receipt for a fresh request without revealing which leaf |
| Bridge | Issuer (attester) + `scripts/preprod-check-original.mjs` | Checks a confirmed Original settlement: the member paid on time and is not defaulted, before issuing a Midnight commitment |
| Chain data | **Koios** (Preprod), no API key | Community-run, decentralised query API. We avoid Blockfrost, which is shutting down its Cardano APIs |
| Wallets | Any CIP-30 Cardano wallet (tested with **Eternl**) | Members link their payment credential with a signed one-time message |

**Why blockchain:** no single organiser should be able to hold or redirect the money, and the rules must be verifiable by every member.
**Why Midnight:** Cardano is public; a credit proof must not expose a member's finances or identity. Midnight's zero-knowledge proofs let a member prove "I have a valid on-time receipt" and nothing more.

**What is live and what is practice:**

| Part | Status |
|---|---|
| Cardano Original contract | **Deployed on Preprod** with a full 4-member run: create, 4 joins, round 1 paid by everyone (three on time; one payment landed after the deadline and the contract recorded it as late), round 2 a member who had not yet received never pays (debt), round 3 a member who had received never pays (default), round 4 the debtor's payout with the debt deducted, then close. Several payments in later rounds were recorded as late because the demo used 3-minute rounds on a slow testnet; the contract flagged each one correctly. Rounds are numbered from 0 in the evidence, and the "slot N" notes in its settlement lines count members from 0 (slot 0 = A). See [docs/testnet-evidence-original.md](docs/testnet-evidence-original.md). Script address: [`addr_test1wqu8kpu8h4uh8aeq6a08l4l8qtfh8u7c5ss6c3ka4u8g6yckdmzud`](https://preprod.cardanoscan.io/address/addr_test1wqu8kpu8h4uh8aeq6a08l4l8qtfh8u7c5ss6c3ka4u8g6yckdmzud) (policy id `387b0787bd7973f720d75e7fd7e702d373f3d8a421ac46ddaf0e8d13`) |
| Cardano → Midnight check | `scripts/preprod-check-original.mjs` checks real Original settlements: an on-time payment is **eligible**; a missed, late or defaulted member's is **not eligible** (results in the evidence file) |
| Midnight receipt contract | Already **deployed on Midnight Preview** at `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19` (same contract as `main`, not redeployed). Original receipts use `registerReceipt` + `proveOnTime` on it; transactions in the evidence file. See [contracts/midnight/README.md](contracts/midnight/README.md). |
| Web app | Next.js, React, TypeScript | Member and organiser workspace, receipts, verification pages, admin |
| Accounts | Better Auth, embedded PostgreSQL (PGlite) | Sign-up, email verification, sessions, TOTP 2FA |
| Cardano | **Aiken** validator + state-token policy (`contracts/cardano`, 65 checks). The earlier contract is kept unchanged in `contracts/cardano-v0` | One state output marked by a circle token, inline datum, exact-value accounting, signed member actions, deadlines via validity intervals; actions Join, Contribute, Settle, Close |
| Midnight | **Compact** contract (`contracts/midnight/orbit_receipt.compact`), compiled with proving and verification keys | `registerReceipt`: an authorised issuer adds a commitment to a Merkle tree. `proveOnTime`: a holder proves membership of their receipt for a fresh request without revealing which leaf |
| Bridge | Issuer (attester) + `scripts/preprod-check-original.mjs` | Checks a confirmed Original settlement: the member paid on time and is not defaulted, before issuing a Midnight commitment |
| Chain data | **Koios** (Preprod), no API key | Community-run, decentralised query API. We avoid Blockfrost, which is shutting down its Cardano APIs |
| Wallets | Any CIP-30 Cardano wallet (tested with **Eternl**) | Members link their payment credential with a signed one-time message |

**Why blockchain:** no single organiser should be able to hold or redirect the money, and the rules must be verifiable by every member.
**Why Midnight:** Cardano is public; a credit proof must not expose a member's finances or identity. Midnight's zero-knowledge proofs let a member prove "I have a valid on-time receipt" and nothing more.

**What is live and what is practice:**

| Part | Status |
|---|---|
| Cardano escrow contract | **Deployed on Preprod.** A full 10-member circle ran with real transactions: contributions, on-time and late payments, settlements, a reserve-covered miss and the final close. See [docs/testnet-evidence.md](docs/testnet-evidence.md). Script address: [`addr_test1wr2pwwxfnhc9szlcll7urzq3plgyp5jr48xryckymgq8exc3x9w68`](https://preprod.cardanoscan.io/address/addr_test1wr2pwwxfnhc9szlcll7urzq3plgyp5jr48xryckymgq8exc3x9w68) (policy id `d41738c99df0580bf8fffdc188110fd040d243a9cc3262c4da007c9b`) |
| Cardano → Midnight check | `scripts/preprod-check.mjs` verified a real on-time settlement as **eligible**, and a late payment and a reserve-covered miss as **not eligible** |
| Midnight receipt contract | **Deployed on Midnight Preview** at `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19` from headless Node scripts (no browser wallet). Transaction hashes: deploy `0fe4ea4fa96b1f522f8b167b1ffb313992b9fcf3897852a24bb90307bfd17d7b` (block 531026); `registerReceipt` for the eligible on-time Cardano payment `f906f06091a4a17684e87e5406eab6c1bc2470a5b6c2e7aeab13d6e732739734` (block 531031); `proveOnTime` for a fresh verifier request `76422bcfee4c7b7196131322897481e4adda5e5ef58d04a18de6ce906df32327` (block 531035). The app's `/verify/midnight` page reads the result from the contract without any wallet. See [contracts/midnight/README.md](contracts/midnight/README.md). |
| Web app | Runs circles in **practice mode** (simulated ledger) with the Original rules, so judges can try every rule in minutes without funding wallets |

## 5. Viability and sustainability

- **Who pays:** lenders pay per verified proof; circle members pay a small fee per pot for a guaranteed circle; later, employers can offer Orbit circles as a staff savings benefit.
- **Adoption path:** (1) workplace and campus circles that already run on WhatsApp; (2) a pilot with one microfinance partner that accepts Orbit receipts; (3) community organisers moving existing circles onto Orbit.
- **Proven demand:** digital savings-circle apps already serve millions of users elsewhere, and lending-circle programmes have shown that circle payments can build credit. Orbit combines both, without a middleman and with privacy.
- **Regulation:** production use would run on an LKR stablecoin or a licensed payment partner, never a speculative token.

## Why Original is better than main

| Situation | `main` | Orbit Original |
|---|---|---|
| A member who has not had their turn never pays | Round pauses; funds stay locked until they pay | Round settles after the grace period; their deposit covers it; the debt comes off their own payout |
| A member who already received stops paying | Reserve covers it only if enough remains, otherwise someone must top up | Their deposit, then the pool, covers it; they are marked defaulted; never blocked |
| Deposit and pool both empty | Not possible to settle | Reduced pot, shortfall recorded, circle continues |
| Who can move a stuck round | Nobody (needs the missing payment or a top-up) | Anyone, after deadline + grace |
| Money locked forever | Possible if a member never pays | Impossible: every state leads to Close, which returns all deposits and the pool and burns the token |
| A circle that never fills | Stuck | Cancelled by anyone after the join deadline, deposits returned |
| Early payout slots | First come | Need a verified on-time receipt (organiser-signed order on chain, receipt checked in the app) |
| Credit receipts | On-time payments | On-time payments by members who are **not defaulted** |
| Tests | 41 Aiken checks | 65 Aiken checks, including a full four-round story and theft attempts |

**Trust split, stated openly:** the contract enforces money and timing; the early-slot rule relies on the organiser signing the payout order after the app checks receipts, and the Cardano → Midnight step relies on the issuer (attester). A trustless bridge is roadmap.

**Further roadmap:** on-chain receipt check for early slots; mobile app in Sinhala and Tamil; an LKR stablecoin; more credit sources (shop credit, rent, welfare societies) feeding one private credit passport.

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
4. In **Debt before your turn**, settle round nine although Member 10 never paid: their deposit covers it and a 5 tADA debt appears in the payout table. In **Default after your turn**, settle and see Member 01 marked defaulted. In **Deposit and pool used up**, settle and see the reduced 44 tADA payout and the recorded shortfall.
5. In **Receipts**, share a link for a settled on-time payment, verify it in a separate tab, and revoke it.

**Run the checks**

```bash
npm test
npm run typecheck
npm run build
```

**Contracts**

- Cardano: `cd contracts/cardano && aiken check && aiken build` (Aiken v1.1.24, 65 checks). The earlier contract: `cd contracts/cardano-v0 && aiken check`.
- Midnight: compiled output is included in `contracts/midnight/generated`. To recompile: `cd contracts/midnight && compact compile +0.36.1 orbit_receipt.compact generated` (Compact toolchain 0.36.1, Linux or WSL). The deploy, register and prove scripts are described in [contracts/midnight/README.md](contracts/midnight/README.md).

Admin setup and optional configuration are described in `docs/` and `.env.example`. To make `/verify/midnight` check live requests, copy `.env.example` to `.env.local` (or set `ORBIT_MIDNIGHT_PREVIEW_CONTRACT` yourself; the deployed address is in `.env.example`) before `npm start`.

**Re-run the Original on-chain demo (optional):** see [onchain-original/README.md](onchain-original/README.md) (`npm run circle`, then `npm run check`). The earlier demo is in [onchain/README.md](onchain/README.md). It needs Node.js, Preprod test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), and no API keys (Koios).

## 7. Demo video

🎥 [ADD UNLISTED YOUTUBE LINK HERE]

## License

Apache 2.0. See [LICENSE](LICENSE).
