# onchain: run a real Orbit circle on Cardano Preprod

Headless Node scripts (TypeScript, Mesh SDK 2.0.1) that deploy the Aiken contract in `../contracts/cardano-v0` on **Cardano Preprod** and run one full circle: open, 10 rounds, close. No browser wallet is involved: the 10 member wallets are recovery phrases in a git-ignored `.env`. Chain data and submission go through `../lib/koios.mjs` (Koios Preprod, no API key).

The evidence from the real run is in [`../docs/testnet-evidence.md`](../docs/testnet-evidence.md).

## Run it

```
cd onchain
npm ci
npm run wallets     # once: creates 10 test wallets in onchain/.env (git-ignored), prints addresses
                    # fund member10 (the funder) from the Preprod faucet
npm run fund        # funder sends each other member what they need, in one transaction
npm run balances
npm run circle      # ~1.5 hours: open, 10 rounds, close. Resumable: if it stops, run it again
npm run check       # runs ../scripts/preprod-check.mjs on the real settlements
```

## What each step does (plain English)

| Step | Who signs | What the validator checks |
|---|---|---|
| **Open** | all 10 members | The funder spends a *seed* UTxO and mints the single **ORBIT** state token. Spending the seed makes the token one-of-a-kind. The token and the funder's bond (2 tADA) and reserve (135 tADA) are locked at the script address with the first `State` datum: members in payout order, round 1, and `opened_ms` = the transaction's upper time bound. |
| **Contribute** | the paying member | The member adds exactly 5 tADA to the state UTxO and their payment flag changes from 0 to **1 (on time)** if the whole transaction validity range is before the deadline, or **2 (late)** if it is entirely after. A range that straddles the deadline is rejected. |
| **Settle** | nobody needed (the recipient pays the fee) | After the deadline, the round's recipient gets the 50 tADA pot. If someone who already received their pot skipped, the **reserve** adds the missing amount, as long as it stays above its floor (5 × round × (10 − round) tADA). The next round opens at this transaction's upper time bound. |
| **Settle round 10** | nobody needed | The pot is paid, the **ORBIT token is burned**, and the unused reserve plus the bond go back to the funder. The circle no longer exists on chain. |

The run includes one **missed payment covered by the reserve** (member01 skips round 3) and one **late payment** (member02 pays round 4 after the deadline).

## Files

| File | What it is |
|---|---|
| `src/provider.ts` | Adapts `../lib/koios.mjs` to Mesh. Replaces Mesh's `KoiosProvider` lookups that hide errors as empty results. Koios's Ogmios endpoint evaluates script costs. |
| `src/wallets.ts` | Loads the 10 member wallets from `.env`. member10 is the funder. |
| `src/orbit.ts` | Applies the seed parameter to the script, encodes the `State` datum, mirrors the rules in `orbit_rules.ak`, and builds the open / contribute / settle transactions. |
| `src/evidence.ts` | Waits for confirmations; records every transaction in `evidence.json` and `../docs/testnet-evidence.md`. |
| `scripts/*.ts` | `generate-wallets`, `fund`, `balances`, `run-circle`, `check-eligibility`, `dry-run` (builds and evaluates the opening transaction without submitting). |
| `circle.json` | The seed and policy of the deployed circle (public). |

## Notes

- **Why 10 wallets?** The validator fixes the circle at 10 members, and every member must sign the opening transaction.
- **Why so slow?** All 10 payments in a round spend the same state UTxO one after another, and each must be in a block (~20 s on Preprod) before the next. Rounds use a 7-minute payment window.
- **Time on chain:** the validator sees a transaction's validity range in milliseconds, but transactions set it in 1-second slots. `src/orbit.ts` converts exactly (Preprod: slot 86400 = 2022-06-21 00:00 UTC).
- **Testnet only.** Never put mainnet funds in these wallets. Never commit `.env`.
