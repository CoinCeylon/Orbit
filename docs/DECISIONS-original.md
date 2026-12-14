# Decisions for Orbit Original

Choices made while building the `original` branch. Each has a one-line reason. Where a rule was ambiguous, the safer reading was taken.

| # | Decision | Reason |
|---|---|---|
| 1 | Started from Janupa's deposit-model contract (`~/orbit/contracts/cardano`), rewritten for the new rules; the teammate's contract moved to `contracts/cardano-v0` | Requested; the deposit model already matches rules 2 and 4a. |
| 2 | The remaining pool at close goes back to the organiser | The organiser seeded it and takes the risk; the 1% fees are a small reward for that. Splitting it among members is a roadmap option. |
| 3 | Debt equals what was actually covered for the member (deposit + pool), not always C | Charging a member for money nobody covered would double-count the shortfall. |
| 4 | A member who has not had their turn draws on the pool too when their deposit is used up (e.g. misses twice) | Rule 4a only mentions the deposit; also using the pool keeps the recipient's pot full, and the debt still makes the member repay it at their turn. |
| 5 | At the debtor's turn the deduction first refills their deposit, then repays the pool | Rule 4a says "refill their deposit"; the pool part repays what the pool lent. |
| 6 | Debt still owed after a member's own turn (payout too small) marks them defaulted | They took the pot while still owing the circle. |
| 7 | The recipient missing their own round is treated as "not yet received" (debt, then deducted at once) | Their turn is now, so the same rule applies and they pay for their own miss. |
| 8 | Settle is allowed immediately once everyone has paid; otherwise after deadline + grace | Faster demo with no loss of safety: nothing is left to wait for. |
| 9 | Each round opens at the upper time bound of the previous settlement (or of the last join) | Like main; a fixed schedule would make every payment late if a settlement were delayed. |
| 10 | Validity ranges are limited to 5 minutes | Stops a settler from stretching time to delay the next round. |
| 11 | A 5 tADA anchor from the organiser stays in the circle output and is returned at close | The output must always meet the ledger's minimum ADA, even when every deposit and the pool are empty; otherwise settlement could become impossible. |
| 12 | The circle output must hold exactly the lovelace its datum accounts for | Money and record can never disagree, so nothing can be skimmed or stranded. |
| 13 | Only one script input per transaction | Blocks double satisfaction (one payment counted for two circles). |
| 14 | The organiser may not be a member | Keeps refunds and payouts to each key unambiguous. |
| 15 | Cancel: if the circle never fills up, anyone may close it after the join deadline and refund everything | "No funds locked forever" must also hold before round 0. |
| 16 | Late payments are allowed until settlement and counted in `late` | Same as main; late money still reaches the recipient, but the payment is not eligible for a receipt. |
| 17 | The Preprod run reuses the funded wallets in the git-ignored `onchain/.env` (member01-04 as A-D, member10 as organiser) | No new secrets to manage; member10 holds the faucet tADA. |
| 18 | In the Preprod run, the "member who has not received" is D (the last turn) and misses round 1 | So the debt is deducted at D's own turn in round 3, as the plan requires. |
| 19 | In the Preprod run, A, defaulted in round 2, pays on time in round 3 | This gives a real "on time but defaulted, so not eligible" case for the Midnight check. |
| 20 | The organiser submits every settlement and the close | It shows that a non-member (anyone) can settle; the contract does not check who submits. |
| 21 | Payment window 3 minutes, grace 30 seconds | Within the requested 2-3 minute rounds. |
22. Practice app rounds the 1% fee up to 1 tADA: the practice ledger stores whole tADA; the contract takes exactly 1%.
23. Practice organiser takes slot 1 only with a verified receipt, otherwise slot 10: rule 6 enforced by the app, matching the organiser-signed payout order on chain.
24. Practice schema upgraded with idempotent ALTER TABLE statements: existing local databases keep working.
25. Retries recompute the validity window and on-time payments need 90 s of margin: D's round-0 payment sent 27 s before the deadline expired unconfirmed, and retries reused the stale window. D then paid round 0 late (recorded honestly in the evidence).
26. The Preprod run is wrapped in a restart loop: a Koios connection timeout during a read crashed it once after round 1; the run resumes from circle.json, so a restart is safe.
27. A 3-minute round window is too short for four sequential payments on Preprod (each waits for a block, plus the 90 s on-time margin): only A paid round 3 on time, B/C/D paid late. All still count as paid; the late flags are recorded honestly and checked. A real circle would use days.
28. tipSlot never returns less than the local clock's slot minus 60 s: one Koios server lagged ~14 blocks, so close transactions built from its tip expired on arrival.
29. The run's state read rejects a circle output created by an earlier step: one Koios server was stuck at block 5526618 and answered about half of all requests with already-spent outputs.

### 10-member run (14 Dec)
30. Members A-J = member01-10; a NEW organiser wallet (phrase only in git-ignored onchain-original/.env): the organiser must not be a member, and all ten member wallets are now members.
31. Funded from member J (held ~9,557 faucet tADA): 60 tADA to the organiser, +20 to E, +15 to F, in one tx (5259bec3…). No wallet was empty, so no NEEDS-HUMAN entry.
32. Full-size amounts kept (5 tADA contribution, 5 deposit, 10 pool, 50 tADA pot) to match main's 10-member circle; every wallet can cover it.
33. Window 7 min + 30 s grace: ten sequential confirmed payments take ~4-6 min on Preprod, leaving the 90 s on-time margin.
34. Plan: r1 A (after turn) + J (before turn) miss; r2 A (pool) + B (deposit) miss; r3 A + B miss so the pool runs out (reduced pot). This makes the reduced pot happen naturally with only three waiting rounds.
35. Settle/join windows capped at 60 s for this run: the next round opens at the settlement's upper bound, so a shorter window removes idle time per round.
36. Separate files (circle-10.json, evidence-10.json, docs/testnet-evidence-original-10.md, contracts/midnight/evidence-original-10.json, new holder key ORBIT_ORIGINAL10_HOLDER_KEY): the 4-member evidence is never touched.
37. The run commits and pushes itself after every two rounds and stops at 09:58 Colombo, marking the evidence partial.
38. Eligibility: B r0 and C r4 (on time, eligible), J r1 (missed), A r4 (defaulted). Midnight receipt for B's r0 payment.
39. Round 0 took 11 min: payments confirm every 50-80 s (Preprod blocks plus a stuck Koios server), so G-J paid late. The on-time margin drops to 45 s for any restart; the running process is not killed mid-transaction, to keep every tx in the evidence. Expect about 7 of 10 rounds before the 09:58 stop.
