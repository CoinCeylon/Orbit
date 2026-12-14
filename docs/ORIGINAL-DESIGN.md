# Orbit Original: a savings circle that can never get stuck

This branch (`original`) is a redesign of the Cardano circle. The goal: **every round can always be settled, and nobody's money can be locked forever.** The version on `main` (kept here as `contracts/cardano-v0`) pauses when a member who has not had their turn stops paying, and its funds stay locked until they pay.

## The rules in plain English

1. **The circle.** N members (4 in the testnet run) take turns receiving the pot, in a fixed payout order. Everyone pays the same contribution C every round. Each round has a deadline and a short grace period. One small token (the circle's "thread" token) marks the single output that holds the circle's money and state.
2. **Joining.** Every member locks a **deposit D = C**. The organiser seeds a **protection pool** (2 × C in the demo). Every settlement adds a **1% fee** of the pot to the pool.
3. **Paying.** Each round, every member pays C, signed with their own key. The contract records whether each payment was **on time** (before the deadline) or **late**, the same way `main` does.
4. **Settling: anyone, always possible.** After the deadline + grace (or as soon as everyone has paid), anyone can settle. For each member who did not pay:
   - **They have not had their turn yet:** their deposit covers the missing payment now (the pool helps if the deposit is used up), and a **debt** is recorded against them. At their own turn, the debt is **deducted from their payout**: first to refill their deposit, the rest back into the pool. The current recipient still gets the full pot.
   - **They already had their turn:** their deposit covers it, then the pool, and the member is **marked defaulted**.
   - **Deposit and pool are both used up:** the recipient gets a **reduced pot**, and the shortfall is recorded. The circle still continues.
5. **Closing: anyone.** After the last round, anyone can close the circle. Each member's remaining deposit goes back to them, the remaining pool goes back to the organiser, and the token is burned. If the circle never fills up by its join deadline, anyone can cancel it in the same way. No money stays locked.
6. **Early turns are earned.** Payout slots before the halfway point should go to members with a verified Midnight receipt.
   - **On-chain:** the organiser must sign the payout order when the circle is created.
   - **In the app:** the app checks the receipt before letting a member take an early slot.
   - The receipt itself lives on Midnight, which a Cardano script cannot read. So the chain enforces "the organiser approved this order", and the app enforces "the organiser only approves early slots for verified members".
7. **Midnight eligibility.** Only an **on-time** payment by a member who is **not defaulted** gives an eligible receipt. A completed circle with zero misses is the strongest record.

## Original vs main

| Situation | main (v0) | Original |
|---|---|---|
| A member who has not had their turn never pays | Round **pauses**; nobody can settle; funds locked until they pay | Round **settles anyway**: deposit (then pool) covers it, a debt is recorded and taken from their own payout later |
| A member who already had their turn misses | Reserve covers it if above a floor; otherwise the reserve must be topped up or the round waits | Deposit, then pool, cover it; member marked **defaulted**; round settles |
| Not enough money to cover a miss | Round cannot settle | Recipient gets a **reduced pot**; shortfall recorded; round settles |
| Who can settle | Anyone, after deadline + grace | Anyone, after deadline + grace (or immediately once everyone has paid) |
| End of circle | Final settle returns reserve + bond to the funder | **Close** returns every member's deposit and the pool to the organiser, burns the token |
| Circle never fills up | n/a (all 10 sign at creation) | **Cancel** after the join deadline refunds every deposit and the pool |
| Can funds be locked forever? | Yes, by one non-payer | **No**: every state has an action anyone can take that moves the money out or forward |
| Members | Exactly 10 | 2 or more (4 in the demo) |
| Who funds the safety net | A funder's reserve | Each member's own deposit first, then an organiser-seeded pool that grows by a 1% fee |
