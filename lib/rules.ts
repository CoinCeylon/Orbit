/**
 * Practice-mode rules for Orbit Original. They mirror the Cardano contract on
 * the `original` branch (contracts/cardano/lib/orbit/rules.ak), in whole tADA:
 *   - settlement is never blocked: after the deadline + grace (or as soon as
 *     everyone paid) the round can always settle;
 *   - a member whose turn is still ahead and who misses: their deposit (then
 *     the pool) covers it and a debt is recorded, deducted from their payout;
 *   - a member who already received and misses: deposit, then pool; defaulted;
 *   - if both are empty, the recipient gets a reduced pot (shortfall recorded);
 *   - 1% of every pot goes to the pool. The practice ledger counts whole tADA,
 *     so the fee is rounded UP to 1 tADA (the contract takes exactly 1%).
 */
export const MEMBERS = 10;
export const DUE = 5;
export const DEPOSIT = DUE;
export const POT = MEMBERS * DUE;
export const HOUR = 3_600_000;
/** Slots before the halfway point need a verified receipt (rule 6). */
export const EARLY_SLOTS = MEMBERS / 2;
export const potFee = (pot: number) => Math.ceil(pot / 100);

export type PaymentTiming = "on_time" | "late" | "covered";
export type Payment = { slot: number; timing: PaymentTiming; amount: number };
export type RoundStatus = "collecting" | "grace" | "ready" | "settled";
export type Book = { slot: number; deposit: number; debt: number; missed: number; defaulted: boolean };

/** Where a round stands. It is never "stuck": after the grace period it is always ready. */
export function inspectRound(round: {
  number: number;
  due_at: Date;
  grace_until: Date;
  settled_at: Date | null;
}, payments: Payment[], now = new Date()) {
  const paidSlots = new Set(payments.map(payment => payment.slot));
  const missing = Array.from({ length: MEMBERS }, (_, index) => index + 1).filter(slot => !paidSlots.has(slot));
  let status: RoundStatus = "ready";
  if (round.settled_at) status = "settled";
  else if (missing.length && now <= round.due_at) status = "collecting";
  else if (missing.length && now < round.grace_until) status = "grace";
  return {
    status,
    collected: payments.reduce((sum, p) => sum + p.amount, 0),
    paid: paidSlots.size,
    missing,
    ahead: missing.filter(slot => slot >= round.number),
    behind: missing.filter(slot => slot < round.number),
  };
}

export type Cover = { slot: number; fromDeposit: number; fromPool: number; uncovered: number; turnAhead: boolean };

/**
 * Settle round `round` (recipient = slot `round`). `paidSlots` are the members
 * who paid; `books` hold every member's deposit and debt; `pool` is the
 * protection pool. Returns the new books and pool and what the recipient gets.
 */
export function settleOriginal(round: number, paidSlots: Set<number>, books: Book[], pool: number) {
  let poolLeft = pool;
  let uncovered = 0;
  const covers: Cover[] = [];
  let next = books.map(book => {
    if (paidSlots.has(book.slot)) return { ...book };
    const fromDeposit = Math.min(DUE, book.deposit);
    const fromPool = Math.min(DUE - fromDeposit, poolLeft);
    const left = DUE - fromDeposit - fromPool;
    const turnAhead = book.slot >= round;
    poolLeft -= fromPool;
    uncovered += left;
    covers.push({ slot: book.slot, fromDeposit, fromPool, uncovered: left, turnAhead });
    return {
      ...book,
      deposit: book.deposit - fromDeposit,
      debt: turnAhead ? book.debt + fromDeposit + fromPool : book.debt,
      missed: book.missed + 1,
      defaulted: book.defaulted || !turnAhead,
    };
  });
  const pot = MEMBERS * DUE - uncovered;
  const fee = Math.min(potFee(pot), pot);
  const recipient = next.find(book => book.slot === round)!;
  const deduction = Math.min(recipient.debt, pot - fee);
  const refill = Math.min(DEPOSIT - recipient.deposit, deduction);
  const stillOwed = recipient.debt - deduction;
  next = next.map(book => book.slot === round
    ? { ...book, deposit: book.deposit + refill, debt: stillOwed, defaulted: book.defaulted || stillOwed > 0 }
    : book);
  return { books: next, pool: poolLeft + fee + deduction - refill, covers, pot, fee, deduction, payout: pot - fee - deduction, shortfall: uncovered };
}

export function roundWindow(opened: Date, hours: number, graceHours: number) {
  const due = new Date(opened.getTime() + hours * HOUR);
  return { opened, due, graceUntil: new Date(due.getTime() + graceHours * HOUR) };
}

/** Only an on-time payment in a settled round, by a member who is not defaulted, earns a receipt. */
export function qualifies(timing: PaymentTiming, settled: Date | null, defaulted = false) {
  return timing === "on_time" && settled !== null && !defaulted;
}
