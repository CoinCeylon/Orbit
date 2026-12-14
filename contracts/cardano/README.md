# Orbit Cardano escrow

Run aiken check and aiken build with Aiken v1.1.24. The compiled Plutus V3 blueprint is plutus.json.

The mint policy and spend validator share one seed output reference. The unique ORBIT marker identifies the continuing circle state. Aiken validates enrollment, signatures, finite payment windows, participant deposits, the reserve floor and the scheduled recipient. The final transaction burns the marker.

See ../../docs/testnet.md for the Preprod handoff and eligibility checker.

## Tests

`aiken check` runs 41 checks: 4 rule tests in `lib/orbit_rules.ak` and 37 validator tests in `validators/orbit.test.ak`. The validator tests cover every rule the Preprod scripts in `../../onchain` exercise: opening (all 10 signatures, seed spent, one token, exact value, opened_ms = upper bound, at most 5 minutes of validity), contributing on time or late (a range that straddles the deadline is rejected), settling (deadline, recipient, pot, next round opening), the reserve covering a missed payment above its floor, and the final settlement that burns the token and returns the reserve and bond. Tests marked `fail` are cheating attempts that must be rejected.

A real Preprod deployment and full circle is recorded in `../../docs/testnet-evidence.md`.

## Version 2 (branch `v2-exit`): Abort a stuck circle

**Problem in v1 (deployed on Preprod):** settlement waits for every member whose turn has not come yet. A member who never pays can therefore freeze the circle, and its funds stay locked.

**v2 adds a fourth action, `Abort { defaulted }`.** Anyone may submit it, but only when all of these hold:

1. **The abort window has passed:** the transaction's lower time bound is at or after the round's deadline + grace period + 7 days (`abort_window_ms` in `lib/orbit_rules.ak`).
2. **The round really cannot settle:** `covered_amount` returns `None`, so a round that could be settled cannot be aborted instead.
3. **The default record is exact:** `defaulted` must equal the slots that did not pay this round. The redeemer becomes a public, validator-checked default record.
4. **The state token is burned:** the ORBIT marker is burned, so the circle is closed for good.
5. **Every refund is paid:** each member who paid this round gets their 5 tADA back, and the funder also gets the remaining reserve and the bond.

**Tests:** 10 new Aiken tests in `validators/orbit.test.ak` (51 checks in total).
- **Allowed:** a non-payer leads to an abort with correct refunds and the right member recorded, and the same works with two non-payers.
- **Rejected:** aborting before the window or right after the deadline, a payer not refunded, the funder short-changed, the wrong or a missing member recorded, no burn, and aborting a round that could still settle.

**Not yet:** v2 is not deployed, and the `onchain/` scripts do not build the Abort transaction yet. Adding the action changes the script hash, so v2 is a new contract; the Preprod circle on `main` uses v1.
