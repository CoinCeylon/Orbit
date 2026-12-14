# Progress log: Orbit Original

Times are Sri Lanka time (UTC+5:30).

- 07:17 Task 1 done: branch `original`, design doc, v0 contract kept at contracts/cardano-v0. Next: contract.
- 07:22 Task 2 done: contract in contracts/cardano, 65 checks pass (aiken check). Next: off-chain scripts in onchain-original/.
- 07:26 Task 3 done: onchain-original/ scripts (Mesh + lib/koios.mjs), members funded from member10 (tx 34bd157d…). Task 4 (Preprod run) started.
- 07:32 Task 6 (app practice mode): Original rules in lib/rules.ts + lib/circles.ts (never paused, deposit then pool, debts, defaults, reduced pot, early slots need a verified receipt, defaulted members get no receipt); 3 new scenarios; npm test 20/20, typecheck and build pass.
- 07:32 Task 5 (checker scripts written): scripts/preprod-check-original.mjs, onchain-original/scripts/check-eligibility.ts, contracts/midnight/scripts/register-original.mjs; real-tx checks run after the Preprod circle settles.
- 07:44 Task 5 (Midnight): registerReceipt fdd48f2c… and proveOnTime fca901ee… on the deployed Preview contract for B's on-time round-0 Original payment (checker: eligible). Request d0683b0f… verified false -> true.
- 08:06 Task 4 (Preprod run): done. 24 txs, create to close, script addr_test1wqu8kpu8h4uh8aeq6a08l4l8qtfh8u7c5ss6c3ka4u8g6yckdmzud. Debt before turn (D, r1), default after turn (A, r2), debt deducted at D's turn (r3, 14.80 tADA), close returned deposits and the 10.80 tADA pool, token burned. Koios had a stuck server; fixed with stale-read guards (decisions 26-29).
- 08:06 Task 5 (eligibility): done. 5/5 real-tx checks as expected (B r0 eligible; D r0 late, D r1 missed, C r2 late, A r3 defaulted: not eligible). Midnight registerReceipt + proveOnTime done earlier.
- 08:06 Task 7 (README): written for Original, with "Why Original is better than main".
- 08:08 Task 8 (fresh clone /tmp/test-original at 52bc078): npm ci OK; npm test 20/20; typecheck OK; build OK; npm start serves /, /guide, /terms, /login, /verify/midnight (200); aiken check 65 (Original) and 41 (v0); git status clean; no secret values in history (14 checked).
- 08:57 10-member run: Midnight registerReceipt 31f20eb1… + proveOnTime 104d4493… (verified false -> true) for B's on-time round-0 payment (checker: eligible).
- 09:02 10-member run: rounds 0-1 settled (31 txs)
- 09:20 10-member run: rounds 0-3 settled (49 txs)
- 09:39 10-member run: rounds 0-5 settled (71 txs)
- 09:51 10-member run: stopped partial after rounds 0-6 (Koios connection failures in round 7, deadline). Eligibility check10 not run.
