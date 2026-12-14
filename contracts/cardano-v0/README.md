# Orbit Cardano escrow

Run aiken check and aiken build with Aiken v1.1.24. The compiled Plutus V3 blueprint is plutus.json.

The mint policy and spend validator share one seed output reference. The unique ORBIT marker identifies the continuing circle state. Aiken validates enrollment, signatures, finite payment windows, participant deposits, the reserve floor and the scheduled recipient. The final transaction burns the marker.

See ../../docs/testnet.md for the Preprod handoff and eligibility checker.

## Tests

`aiken check` runs 41 checks: 4 rule tests in `lib/orbit_rules.ak` and 37 validator tests in `validators/orbit.test.ak`. The validator tests cover every rule the Preprod scripts in `../../onchain` exercise: opening (all 10 signatures, seed spent, one token, exact value, opened_ms = upper bound, at most 5 minutes of validity), contributing on time or late (a range that straddles the deadline is rejected), settling (deadline, recipient, pot, next round opening), the reserve covering a missed payment above its floor, and the final settlement that burns the token and returns the reserve and bond. Tests marked `fail` are cheating attempts that must be rejected.

A real Preprod deployment and full circle is recorded in `../../docs/testnet-evidence.md`.
