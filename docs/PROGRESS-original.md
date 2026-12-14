# Progress log: Orbit Original

Times are Sri Lanka time (UTC+5:30).

- 07:17 Task 1 done: branch `original`, design doc, v0 contract kept at contracts/cardano-v0. Next: contract.
- 07:22 Task 2 done: contract in contracts/cardano, 65 checks pass (aiken check). Next: off-chain scripts in onchain-original/.
- 07:26 Task 3 done: onchain-original/ scripts (Mesh + lib/koios.mjs), members funded from member10 (tx 34bd157d…). Task 4 (Preprod run) started.
- 07:32 Task 6 (app practice mode): Original rules in lib/rules.ts + lib/circles.ts (never paused, deposit then pool, debts, defaults, reduced pot, early slots need a verified receipt, defaulted members get no receipt); 3 new scenarios; npm test 20/20, typecheck and build pass.
- 07:32 Task 5 (checker scripts written): scripts/preprod-check-original.mjs, onchain-original/scripts/check-eligibility.ts, contracts/midnight/scripts/register-original.mjs; real-tx checks run after the Preprod circle settles.
- 07:44 Task 5 (Midnight): registerReceipt fdd48f2c… and proveOnTime fca901ee… on the deployed Preview contract for B's on-time round-0 Original payment (checker: eligible). Request d0683b0f… verified false -> true.
