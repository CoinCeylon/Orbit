# Orbit Original: Cardano contract

Aiken v1.1.24, stdlib v4.0.0, Plutus V3. One parameterised script `circle` is both the **circle token's minting policy** and the **spend validator** of the single output that holds the circle's money and state. Its parameter is a seed output the organiser spends at creation, so every circle's token is unique.

| File | What it is |
|---|---|
| `lib/orbit/types.ak` | Datum, members and actions, plus the constants: 5 tADA anchor, 1% fee, 5-minute maximum validity range |
| `lib/orbit/rules.ak` | The money rules as pure functions: `holdings`, join, contribute, `settle_round` (all default rules), close |
| `validators/circle.ak` | The validator: checks each transaction matches the rules exactly |
| `validators/circle.test.ak` | 65 checks: every rule, every theft attempt, and a full four-round story |

**Actions:**
- `CreateCircle` (mint) needs the seed spent, one token, a clean starting state, the anchor and pool locked, and the **organiser's signature on the payout order**.
- `Join` needs the member's signature, is only possible before the join deadline, and locks a deposit equal to one contribution.
- `Contribute` needs the member's signature and records whether the payment was on time or late.
- `Settle` can be submitted by anyone: immediately once everyone has paid, otherwise after the deadline + grace. It has **no other failure case**.
- `Close` can also be submitted by anyone: after the last round, or once the join deadline has passed if the circle never filled up. It returns every deposit and the pool, and burns the token.

The rules themselves are explained in plain English in [`../../docs/ORIGINAL-DESIGN.md`](../../docs/ORIGINAL-DESIGN.md).

```
aiken check   # 65 checks
aiken build   # writes plutus.json
```

The teammate's contract that `main` deployed (`docs/testnet-evidence.md`) is kept unchanged in `../cardano-v0`.
