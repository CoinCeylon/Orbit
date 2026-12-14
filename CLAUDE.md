# Orbit — project context for Claude Code

Read this whole file before doing anything. It is the single source of truth for this project.
If something here conflicts with what a team member asks, follow the team member but point out the conflict.

## 1. What we are building

**Orbit: a trustless rotating savings circle that turns members' on-time payments into a private credit proof a lender can verify.**

- A rotating savings circle (formally a ROSCA, known in Sri Lanka as seettu / cheetu): N members each pay a fixed amount every round; each round one member receives the whole pot, until everyone has had a turn.
- Problems we solve:
  1. Trust breaks: organisers can disappear with money; members can stop paying after taking the pot.
  2. Reliable savers have no credit record a lender accepts.
- Money and rules live on **Cardano** (public). Each member's reputation record lives privately on **Midnight**, and the member proves facts about it with zero-knowledge proofs.
- Pitch line: "Orbit doesn't make savings circles risk-free; it makes trust provable."

Event: **UniHack 2026** (CoinCeylon, University of Kelaniya). Theme: Blockchain for Real-World Adoption. Hybrid Cardano + Midnight projects are favoured.
Judging: Viability & Adoption 30%, Technical Execution 25%, Pitch & Demo 25%, Innovation 20%.

## 2. Hard rules (never break these)

- **Testnets only.** Cardano Preprod and Midnight Preview (the testnet the teammate's Midnight build targets). Never mainnet.
- **Never commit seed phrases, private keys, mnemonics or API keys.** Use `.env` files that are git-ignored, and commit `.env.example` with placeholder values only. Check `git status` before every commit.
- **Licence: Apache 2.0.** Every package's `package.json` / `aiken.toml` should say Apache-2.0.
- **This repository (github.com/CoinCeylon/Orbit) is the official UniHack repo.** All final code must be here; personal repos are not accepted for judging. The hard deadline is **14 Dec 2026, 12:00 noon (Asia/Colombo)**, after which the organisers lock the repo. **Feature freeze: 14 Dec 09:00**: after that, only README/docs fixes and bug fixes, no new features.
- AI assistance is allowed by the organisers, **but every team member must be able to explain the code**. So:
  - Keep code simple and readable over clever.
  - Comment the *why* in every validator / circuit.
  - After finishing a component, add a short plain-English explanation to `docs/` (`docs/architecture.md`, `docs/testnet.md`).
- Do not invent APIs. Midnight and Aiken change quickly: **check the current official docs before writing Compact or Aiken code**, and pin versions.

## 3. Base project (changed 14 Dec 2026)

> **The submission is now based on the teammate's project** (the "Orbit_UniHack_Project" zip), unzipped at the root of this repo: its Next.js app, its Cardano contract and its Midnight contract. Janupa's earlier solo work (Aiken `circle` validator with 32 tests, Mesh/Koios off-chain scripts) lives in a separate local folder (`~/orbit`) and is **not** part of this repo unless we deliberately port something over.

What the base project contains (see `README.md`, `docs/architecture.md`, `docs/testnet.md`):
- **Web app** (Next.js 16, React 19, Better Auth with email verification and TOTP 2FA, embedded PostgreSQL via PGlite, data in `.orbit/`). Practice circles of ten members with simulated deposits, payouts, reserve draws and pauses; receipts with revocable share links; admin panel.
- **Cardano** (`contracts/cardano`, Aiken v1.1.24, Plutus V3): escrow validator + one-shot ORBIT marker (state token) parameterised by a seed output reference; enrollment, signatures, finite payment windows, deposits, reserve floor, scheduled recipient; final tx burns the marker. `scripts/preprod-check.mjs` checks an on-time settlement on Preprod.
- **Midnight** (`contracts/midnight`, Compact toolchain 0.36.1, compact-runtime 0.21.0, Preview): `orbit_receipt.compact` with `registerReceipt` (issuer adds a commitment) and `proveOnTime` (holder proves an on-time payment against a verifier request). Compiled output and keys in `contracts/midnight/generated/`.
- The attester/issuer is the trusted link between the chains (be open about this; a trustless bridge is roadmap).

**Wallet and provider rules (still apply):**
- **No Lace anywhere.** Lace is unreliable on Janupa's laptop (Send never calculates a fee). Cardano browser wallet = **Eternl** (CIP-30, `window.cardano.eternl`). Midnight runs headless from Node scripts with the local proof server.
- **No Blockfrost** (shutting down; Preprod ends 30 Dec 2026). Use **Koios Preprod** (`https://preprod.koios.rest/api/v1`, no API key). Keep the chain provider in one module and import it everywhere.
- **Known gap at import time (14 Dec):** the teammate's code still refers to Lace (`components/wallet-checks.tsx`, `app/guide/page.tsx`, `app/privacy/page.tsx`, `contracts/midnight/sdk.mjs`, `README.md`). Switch these to Eternl before the feature freeze if time allows; otherwise document it honestly. (Blockfrost was replaced by Koios on 14 Dec: see the progress log.)

Contributions use test ADA, presented as a stand-in for LKR. We do NOT create a cryptocurrency or speculative token.

## 4. Repository layout

```
CLAUDE.md, README.md, LICENSE (Apache 2.0), .gitignore, .env.example
package.json, package-lock.json, next.config.mjs, tsconfig.json, proxy.ts, compose.yaml
app/            Next.js pages (workspace, auth, verify, api routes)
components/     UI components (wallet checks, forms, nav)
lib/            auth, db, circles, rules, receipts, cardano-wallet, mail, config
db/             SQL schema + auth schema
contracts/
  cardano/      Aiken project (validators/orbit.ak, lib/orbit_rules.ak, plutus.json)
  midnight/     orbit_receipt.compact, witnesses.mjs, sdk.mjs, generated/
scripts/        start.mjs, inbox.mjs, preprod-check.mjs
tests/          node:test suites (auth, circles, wallet, midnight, preprod)
docs/           architecture.md, testnet.md
public/         explainer video + captions
```

Never commit: `.env*` (except `.env.example`), `.orbit/` (local DB, auth secret, mail), `node_modules/`, `.next/`, keys, wallet files, `.agents/`, `.claude/`, `skills-lock.json`.

## 5. Environment

- Node.js **22.16+ or 24** (not 23). Run `npm ci` then `npm start` (http://127.0.0.1:3000); `npm test`, `npm run typecheck`, `npm run build`.
- Aiken v1.1.24 (Ubuntu). Compact toolchain 0.36.1 (compile inside WSL/Linux). Docker Desktop (WSL 2) for the optional Postgres and the Midnight proof server (`docker compose --profile midnight up proof-server`).
- Work from the Linux filesystem in WSL (`~/orbit-submit`), not `/mnt/c` or `/mnt/d`: WSL's bridge to the Windows drives stalls with big `node_modules`.

## 6. Timeline (14 Dec 2026)

| Time (Asia/Colombo) | Milestone |
|---|---|
| ~03:40 | Initial submission pushed: teammate's app + Cardano + Midnight contracts |
| until 09:00 | Fixes only: Lace → Eternl, Blockfrost → Koios, README/demo notes, tests green |
| **09:00** | **Feature freeze** |
| 09:00–12:00 | Docs, demo video link, final push |
| **12:00** | **Hard deadline, repo locked** |
| 17 Dec | Finale, University of Kelaniya |

## 7. How to work with this team

- Registered team of 5 students; Janupa is driving the submission and must be able to explain every part to the judges, so explain each step in plain language and keep changes small.
- Time is the main constraint: prefer the smallest change that works; flag anything that risks the deadline before starting it.
- When unsure about a Midnight/Aiken API, look it up in the official docs first and say what version you used.
- Check `git status` before every commit. Never push to a remote or create releases without being asked.

## 8. Progress log

**Last updated: 14 Dec 2026**

- Official repo was empty; initial submission = teammate's project at the repo root plus this CLAUDE.md, with a stricter `.gitignore` (keys, wallet files, local AI-skill folders).
- Checked 14 Dec: `npm ci`, `npm test`, `npm run typecheck`, `npm run build`, `aiken check` (4 tests), `aiken build` all pass; `npm start` serves http://127.0.0.1:3000.
- Done 14 Dec: Blockfrost removed. `lib/koios.mjs` is the one Cardano chain-data module (Koios Preprod, no API key, never swallows errors, 5 s connection-attempt fix, datum bytes via `datum_info` when Koios sends JSON only). `scripts/preprod-check.mjs` uses it; tests cover the Koios shape and every failure path; checked against real Preprod transactions.
- 14 Dec: `onchain/` (Mesh 2.0.1 + Koios via `lib/koios.mjs`, 10 headless member wallets in git-ignored `onchain/.env`) deploys `contracts/cardano` on Preprod and runs a full circle (open, 10 rounds incl. a reserve-covered miss and a late payment, burn). Evidence and checker results: `docs/testnet-evidence.md`. 37 new validator tests in `contracts/cardano/validators/orbit.test.ak` (41 Aiken checks total).
- 14 Dec: Midnight receipt contract deployed on **Preview** at `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19` with headless scripts in `contracts/midnight/scripts` (Wallet SDK 2.x, Midnight.js 5.0.2, proof server 9.0.2 in Docker). registerReceipt issued for member02's on-time round-3 Cardano payment (checked with `preprod-check`), proveOnTime verified a fresh request; `/verify/midnight` shows "Verified" for it. `.env.example` has `ORBIT_MIDNIGHT_PREVIEW_CONTRACT`. Secrets in git-ignored `contracts/midnight/.env`.
- Open: replace Lace with Eternl in the teammate's code (see section 3).
