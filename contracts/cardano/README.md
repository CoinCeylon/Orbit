# Orbit: Cardano contracts (Aiken)

The circle validator and the Circle NFT minting policy, in one script.

| | Version |
|---|---|
| Aiken compiler | v1.1.24 |
| aiken-lang/stdlib | v4.0.0 |
| Plutus | V3 |

## Files

| File | What it is |
|---|---|
| `lib/orbit/types.ak` | The datum (circle state), member record and redeemers |
| `lib/orbit/rules.ak` | The rules as plain "state before → state after" functions, including the default rules |
| `validators/circle.ak` | The validator: checks each transaction matches the rules |
| `validators/circle.test.ak` | 32 tests: every rule, both default cases, and cheating attempts |
| `plutus.json` | Compiled output (blueprint) used by the app. Regenerate with `aiken build` |

## Commands

```bash
aiken check          # compile and run all tests
aiken check -m default   # run only tests whose name contains "default"
aiken build          # write plutus.json
```

The validator takes one parameter (`seed`: an `OutputReference` the organiser owns). The app applies it per circle, so every circle gets its own script address and its own NFT policy.

See `docs/HOW_IT_WORKS.md` at the repo root for a plain-English explanation.
