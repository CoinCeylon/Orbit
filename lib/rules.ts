export const MEMBERS = 10;
export const DUE = 5;
export const POT = MEMBERS * DUE;
export const HOUR = 3_600_000;
export type PaymentTiming = "on_time" | "late" | "covered";
export type Payment = { slot: number; timing: PaymentTiming; amount: number };

export type RoundStatus = "collecting" | "grace" | "missing" | "short" | "ready" | "settled";

export function inspectRound(round: {
  number: number;
  due_at: Date;
  grace_until: Date;
  settled_at: Date | null;
}, payments: Payment[], reserve: number, now = new Date()) {
  const paidSlots = new Set(payments.map(payment => payment.slot));
  const missing = Array.from({ length: MEMBERS }, (_, index) => index + 1).filter(slot => !paidSlots.has(slot));
  const waiting = missing.filter(slot => slot >= round.number);
  const draw = waiting.length ? 0 : missing.length * DUE;
  const minimum = DUE * round.number * (MEMBERS - round.number);
  const shortfall = Math.max(0, minimum + draw - reserve);

  let status: RoundStatus = "ready";
  if (round.settled_at) status = "settled";
  else if (now <= round.due_at) status = "collecting";
  else if (now < round.grace_until) status = "grace";
  else if (waiting.length) status = "missing";
  else if (shortfall > 0) status = "short";

  return { status, collected: payments.reduce((sum, p) => sum + p.amount, 0), paid: paidSlots.size, missing, waiting, draw, minimum, shortfall };
}

export function roundWindow(opened: Date, hours: number, graceHours: number) {
  const due = new Date(opened.getTime() + hours * HOUR);
  return { opened, due, graceUntil: new Date(due.getTime() + graceHours * HOUR) };
}

export function qualifies(timing: PaymentTiming, settled: Date | null) {
  return timing === "on_time" && settled !== null;
}
