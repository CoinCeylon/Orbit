# onchain-original: run Orbit Original on Cardano Preprod

Headless Node scripts (TypeScript, Mesh SDK 2.0.1) that deploy the **Orbit Original** contract (`../contracts/cardano`) on **Cardano Preprod** and run a real 4-member circle.
- **Chain data** comes from Koios, through the project's one module `../lib/koios.mjs`. No API key is needed, and Blockfrost is not used.
- **No browser wallet:** the scripts sign with test wallets.
- **Evidence:** every transaction is recorded in [`../docs/testnet-evidence-original.md`](../docs/testnet-evidence-original.md).

## Wallets

No new keys are created. The scripts reuse the funded test wallets in the git-ignored `../onchain/.env`: `member01` to `member04` are members A to D (in payout order), and `member10` (the faucet-funded wallet) is the organiser. Recovery phrases are never printed or committed.

## Run

```
npm ci
npm run balances   # show the five wallets
npm run fund       # organiser tops each member up to 60 tADA (one transaction)
npm run circle     # create, join, 4 rounds, close (about 30 min; resumable)
npm run check      # eligibility checks on the real settlements
```

`circle` is **resumable**. It stores the seed in `circle.json`; if it stops, run it again and it continues from the circle's on-chain state. To start a brand-new circle, delete `circle.json` and `evidence.json`.

## The scenario

| Round | Receives | What happens |
|---|---|---|
| 0 | A | Everyone pays on time; settled at once |
| 1 | B | **D, whose turn is still ahead, never pays.** The round still settles after deadline + grace: D's deposit covers it and a 5 tADA debt is recorded |
| 2 | C | **A, who already received, never pays.** A's deposit covers it and A is marked defaulted. C pays late |
| 3 | D | Everyone pays. **D's debt is deducted from D's payout** and refills D's deposit |
| close | | Every remaining deposit goes back, the pool and anchor go to the organiser, and the token is burned |

## Files

| File | What it does |
|---|---|
| `src/provider.ts` | Adapts `../lib/koios.mjs` to Mesh (strict lookups that never hide errors; Koios's Ogmios evaluates scripts) |
| `src/wallets.ts` | Loads members A to D and the organiser from `../onchain/.env` |
| `src/original.ts` | The script with its seed applied, the datum, a mirror of the contract rules, and the create / join / contribute / settle / close transactions |
| `src/evidence.ts` | Waits for confirmations and writes `evidence.json` and the evidence page |
| `scripts/run-circle.ts` | The scenario above |
| `scripts/check-eligibility.ts` | Runs `../scripts/preprod-check-original.mjs` on the real settlements |
