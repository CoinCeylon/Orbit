/**
 * Builds the transactions that the Orbit Original validator
 * (contracts/cardano/validators/circle.ak) checks.
 *
 * The rules here mirror contracts/cardano/lib/orbit/rules.ak exactly. If they
 * ever disagreed, the validator would reject the transaction (Koios's Ogmios
 * evaluates every script before we submit), so the chain stays the judge.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  MeshTxBuilder,
  applyParamsToScript,
  deserializeDatum,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  resolveScriptHash,
  serializePlutusScript,
  stringToHex,
  type Asset,
  type Data,
  type UTxO,
} from "@meshsdk/core";
import { NETWORK_ID, provider } from "./provider.js";
import { koios } from "../../lib/koios.mjs";
import type { Party } from "./wallets.js";

// ---------------------------------------------------------------------------
// Constants (must match lib/orbit/types.ak)
// ---------------------------------------------------------------------------
export const TOKEN_HEX = stringToHex("ORBIT_CIRCLE");
export const ANCHOR = 5_000_000;
export const FEE_DIVISOR = 100;
export const MAX_RANGE_MS = 300_000;

// ---------------------------------------------------------------------------
// Time: Preprod slots <-> POSIX ms (1 slot = 1 s)
// ---------------------------------------------------------------------------
const ZERO_TIME = 1_655_769_600_000;
const ZERO_SLOT = 86_400;
export const slotToMs = (slot: number) => ZERO_TIME + (slot - ZERO_SLOT) * 1000;
export const msToSlot = (ms: number) => ZERO_SLOT + Math.floor((ms - ZERO_TIME) / 1000);
export const nowSlot = () => msToSlot(Date.now());
/** Slot of the newest block: the node checks lower bounds against this, not the wall clock. */
/**
 * Upper bound (seconds from now) for settle/join windows. The next round opens
 * at the settlement's upper bound, so the 10-member run keeps it short (60 s)
 * to avoid idle time; the 4-member run used 90 s.
 */
const SHORT_S = process.env.ORBIT_RUN === "10" ? 60 : 90;

export async function tipSlot(): Promise<number> {
  const [tip] = await koios("/tip");
  if (!Number.isSafeInteger(tip?.abs_slot)) throw new Error("Koios returned no tip slot");
  // Some Koios servers lag several blocks behind. A lower bound taken from a
  // stale tip makes the window close before the transaction reaches a node,
  // so never go further back than one minute before the local clock's slot.
  return Math.max(tip.abs_slot, nowSlot() - 60);
}

// ---------------------------------------------------------------------------
// Script
// ---------------------------------------------------------------------------
const BLUEPRINT = join(dirname(fileURLToPath(import.meta.url)), "../../contracts/cardano/plutus.json");
export type Seed = { txHash: string; outputIndex: number };
export type CircleScript = { seed: Seed; cbor: string; policy: string; address: string; unit: string };

export function circleScript(seed: Seed): CircleScript {
  const blueprint = JSON.parse(readFileSync(BLUEPRINT, "utf8"));
  const v = blueprint.validators.find((x: any) => x.title === "circle.circle.spend");
  if (!v) throw new Error("circle.circle.spend not found in plutus.json (run aiken build)");
  const cbor = applyParamsToScript(v.compiledCode, [mConStr0([seed.txHash, seed.outputIndex])]);
  const policy = resolveScriptHash(cbor, "V3");
  const { address } = serializePlutusScript({ code: cbor, version: "V3" }, undefined, NETWORK_ID);
  return { seed, cbor, policy, address, unit: policy + TOKEN_HEX };
}

// ---------------------------------------------------------------------------
// Datum (field order exactly as in types.ak)
// ---------------------------------------------------------------------------
export type Member = { pkh: string; joined: boolean; paid: number; deposit: number; debt: number; missed: number; late: number; defaulted: boolean };
export type Circle = {
  organiser: string;
  members: Member[];
  contribution: number;
  pool: number;
  joinDeadline: number;
  openedMs: number;
  windowMs: number;
  graceMs: number;
  round: number;
  shortfall: number;
};

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));
export const circleToData = (d: Circle): Data =>
  mConStr0([
    d.organiser,
    d.members.map(m => mConStr0([m.pkh, bool(m.joined), m.paid, m.deposit, m.debt, m.missed, m.late, bool(m.defaulted)])),
    d.contribution, d.pool, d.joinDeadline, d.openedMs, d.windowMs, d.graceMs, d.round, d.shortfall,
  ]);

export function circleFromCbor(cbor: string): Circle {
  const f: any[] = (deserializeDatum(cbor) as any).fields;
  const int = (x: any) => Number(x.int);
  const b = (x: any) => Number(x.constructor) === 1;
  return {
    organiser: f[0].bytes,
    members: f[1].list.map((m: any) => ({
      pkh: m.fields[0].bytes, joined: b(m.fields[1]), paid: int(m.fields[2]), deposit: int(m.fields[3]),
      debt: int(m.fields[4]), missed: int(m.fields[5]), late: int(m.fields[6]), defaulted: b(m.fields[7]),
    })),
    contribution: int(f[2]), pool: int(f[3]), joinDeadline: int(f[4]), openedMs: int(f[5]),
    windowMs: int(f[6]), graceMs: int(f[7]), round: int(f[8]), shortfall: int(f[9]),
  };
}

const Join = (pkh: string) => mConStr0([pkh]);
const Contribute = (pkh: string) => mConStr1([pkh]);
const Settle = () => mConStr2([]);
const Close = () => mConStr3([]);
const CreateCircle = () => mConStr0([]);
const BurnCircle = () => mConStr1([]);

// ---------------------------------------------------------------------------
// Rules (mirror of lib/orbit/rules.ak)
// ---------------------------------------------------------------------------
export const holdings = (d: Circle) =>
  ANCHOR + d.pool + d.members.reduce((s, m) => s + m.deposit + (m.paid > 0 ? d.contribution : 0), 0);
export const allJoined = (d: Circle) => d.members.every(m => m.joined);
export const allPaid = (d: Circle) => d.members.every(m => m.paid > 0);
export const isFinished = (d: Circle) => d.round >= d.members.length;
export const deadline = (d: Circle) => d.openedMs + d.windowMs;
const update = (d: Circle, pkh: string, f: (m: Member) => Member): Circle => ({ ...d, members: d.members.map(m => (m.pkh === pkh ? f(m) : m)) });

export function afterJoin(d: Circle, pkh: string, now: number): Circle {
  const j = update(d, pkh, m => ({ ...m, joined: true, deposit: d.contribution }));
  return allJoined(j) ? { ...j, openedMs: now } : j;
}
export const afterContribute = (d: Circle, pkh: string, flag: number): Circle =>
  update(d, pkh, m => ({ ...m, paid: flag, late: flag === 2 ? m.late + 1 : m.late }));

/** Same three steps as settle_round in rules.ak. Returns the next state, the payout and what happened. */
export function settleRound(d: Circle, now: number) {
  const r = d.round, c = d.contribution, n = d.members.length;
  let pool = d.pool, uncovered = 0;
  const notes: string[] = [];
  let members = d.members.map((m, i) => {
    if (m.paid > 0) return { ...m, paid: 0 };
    const fromDeposit = Math.min(c, m.deposit);
    const fromPool = Math.min(c - fromDeposit, pool);
    const unc = c - fromDeposit - fromPool;
    pool -= fromPool;
    uncovered += unc;
    const ahead = i >= r;
    notes.push(`slot ${i} missed: deposit covered ${fromDeposit / 1e6}, pool ${fromPool / 1e6}, uncovered ${unc / 1e6}; ${ahead ? `debt +${(fromDeposit + fromPool) / 1e6}` : "marked defaulted"}`);
    return { ...m, paid: 0, deposit: m.deposit - fromDeposit, debt: ahead ? m.debt + fromDeposit + fromPool : m.debt, missed: m.missed + 1, defaulted: m.defaulted || !ahead };
  });
  const pot = n * c - uncovered;
  const fee = Math.floor(pot / FEE_DIVISOR);
  const rec = members[r]!;
  const deduction = Math.min(rec.debt, pot - fee);
  const refill = Math.min(c - rec.deposit, deduction);
  const stillOwed = rec.debt - deduction;
  if (deduction > 0) notes.push(`recipient's debt ${deduction / 1e6} deducted: ${refill / 1e6} refills their deposit, ${(deduction - refill) / 1e6} repays the pool`);
  members = members.map((m, i) => (i === r ? { ...m, deposit: m.deposit + refill, debt: stillOwed, defaulted: m.defaulted || stillOwed > 0 } : m));
  const next: Circle = { ...d, members, pool: pool + fee + deduction - refill, round: r + 1, openedMs: now, shortfall: d.shortfall + uncovered };
  return { next, payout: pot - fee - deduction, pot, fee, deduction, uncovered, notes };
}

// ---------------------------------------------------------------------------
// Chain access
// ---------------------------------------------------------------------------
export type Live = { utxo: UTxO; circle: Circle };

export async function fetchLive(script: CircleScript): Promise<Live | undefined> {
  const utxos = await provider.fetchAddressUTxOs(script.address, script.unit);
  const utxo = utxos.find(u => u.output.amount.some(a => a.unit === script.unit));
  if (!utxo) return undefined;
  if (!utxo.output.plutusData) throw new Error("Circle output has no inline datum");
  return { utxo, circle: circleFromCbor(utxo.output.plutusData) };
}

const lovelaceOf = (amount: Asset[]) => Number(amount.find(a => a.unit === "lovelace")?.quantity ?? 0);
const ada = (lovelace: number): Asset[] => [{ unit: "lovelace", quantity: String(lovelace) }];
const circleValue = (script: CircleScript, d: Circle): Asset[] => [
  { unit: "lovelace", quantity: String(holdings(d)) },
  { unit: script.unit, quantity: "1" },
];
const builder = () => new MeshTxBuilder({ fetcher: provider, submitter: provider, evaluator: provider });

function collateral(utxos: UTxO[]): UTxO {
  const c = utxos
    .filter(u => u.output.amount.length === 1 && lovelaceOf(u.output.amount) >= 5_000_000)
    .sort((a, b) => lovelaceOf(a.output.amount) - lovelaceOf(b.output.amount))[0];
  if (!c) throw new Error("No plain-ADA UTxO of 5+ tADA for collateral");
  return c;
}

export type Window = { lowerSlot: number; upperSlot: number };
export type Built = Window & { txHash: string };

// ---------------------------------------------------------------------------
// Create: mint the token, lock anchor + pool, organiser signs the payout order
// ---------------------------------------------------------------------------
export async function createCircle(o: { organiser: Party; members: Party[]; contribution: number; pool: number; joinDeadline: number; windowMs: number; graceMs: number }) {
  const utxos = await o.organiser.wallet.getUtxos();
  const seedUtxo = [...utxos].sort((a, b) => lovelaceOf(b.output.amount) - lovelaceOf(a.output.amount))[0]!;
  const script = circleScript({ txHash: seedUtxo.input.txHash, outputIndex: seedUtxo.input.outputIndex });
  const circle: Circle = {
    organiser: o.organiser.pkh,
    members: o.members.map(m => ({ pkh: m.pkh, joined: false, paid: 0, deposit: 0, debt: 0, missed: 0, late: 0, defaulted: false })),
    contribution: o.contribution, pool: o.pool, joinDeadline: o.joinDeadline, openedMs: 0,
    windowMs: o.windowMs, graceMs: o.graceMs, round: 0, shortfall: 0,
  };
  const tip = await tipSlot();
  const lowerSlot = tip - 60, upperSlot = nowSlot() + 120;
  const coll = collateral(utxos.filter(u => u !== seedUtxo));
  const tx = builder()
    .txIn(seedUtxo.input.txHash, seedUtxo.input.outputIndex, seedUtxo.output.amount, seedUtxo.output.address)
    .mintPlutusScriptV3()
    .mint("1", script.policy, TOKEN_HEX)
    .mintingScript(script.cbor)
    .mintRedeemerValue(CreateCircle())
    .txOut(script.address, circleValue(script, circle))
    .txOutInlineDatumValue(circleToData(circle))
    .requiredSignerHash(o.organiser.pkh)
    .invalidBefore(lowerSlot)
    .invalidHereafter(upperSlot)
    .txInCollateral(coll.input.txHash, coll.input.outputIndex, coll.output.amount, coll.output.address)
    .changeAddress(o.organiser.address)
    .selectUtxosFrom(utxos.filter(u => u !== seedUtxo));
  const signed = await o.organiser.wallet.signTx(await tx.complete(), true);
  const txHash = await provider.submitTx(signed);
  return { txHash, script, circle, lowerSlot, upperSlot };
}

// ---------------------------------------------------------------------------
// Spend the circle output (join, contribute, settle, close)
// ---------------------------------------------------------------------------
async function spendCircle(o: {
  payer: Party;
  script: CircleScript;
  live: Live;
  redeemer: Data;
  next?: Circle;
  payments?: { address: string; lovelace: number }[];
  requiredSigner?: string;
  burn?: boolean;
} & Window): Promise<Built> {
  const utxos = await o.payer.wallet.getUtxos();
  const coll = collateral(utxos);
  const u = o.live.utxo;
  const tx = builder()
    .spendingPlutusScriptV3()
    .txIn(u.input.txHash, u.input.outputIndex, u.output.amount, u.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(o.redeemer)
    .txInScript(o.script.cbor);
  if (o.next) tx.txOut(o.script.address, circleValue(o.script, o.next)).txOutInlineDatumValue(circleToData(o.next));
  for (const p of o.payments ?? []) if (p.lovelace > 0) tx.txOut(p.address, ada(Math.max(p.lovelace, 1_000_000)));
  if (o.burn) tx.mintPlutusScriptV3().mint("-1", o.script.policy, TOKEN_HEX).mintingScript(o.script.cbor).mintRedeemerValue(BurnCircle());
  if (o.requiredSigner) tx.requiredSignerHash(o.requiredSigner);
  tx.invalidBefore(o.lowerSlot)
    .invalidHereafter(o.upperSlot)
    .txInCollateral(coll.input.txHash, coll.input.outputIndex, coll.output.amount, coll.output.address)
    .changeAddress(o.payer.address)
    .selectUtxosFrom(utxos);
  const signed = await o.payer.wallet.signTx(await tx.complete(), true);
  const txHash = await provider.submitTx(signed);
  return { txHash, lowerSlot: o.lowerSlot, upperSlot: o.upperSlot };
}

/** A short window that the node accepts now: lower bound from the chain tip. */
async function nowWindow(maxUpperMs?: number): Promise<Window> {
  const tip = await tipSlot();
  const lowerSlot = tip - 30;
  let upperSlot = Math.min(nowSlot() + (SHORT_S === 60 ? 60 : 150), lowerSlot + MAX_RANGE_MS / 1000);
  if (maxUpperMs !== undefined) upperSlot = Math.min(upperSlot, msToSlot(maxUpperMs));
  return { lowerSlot, upperSlot };
}

export async function joinCircle(member: Party, script: CircleScript, live: Live) {
  const d = live.circle;
  const w = await nowWindow(d.joinDeadline);
  const next = afterJoin(d, member.pkh, slotToMs(w.upperSlot));
  const built = await spendCircle({ payer: member, script, live, redeemer: Join(member.pkh), next, requiredSigner: member.pkh, ...w });
  return { ...built, next };
}

/**
 * On time: the whole range is inside [opened, deadline]. Late: it starts after
 * the deadline. Returns null if neither can be built right now.
 */
export async function contributionWindow(d: Circle, late: boolean): Promise<Window | null> {
  const tip = await tipSlot();
  const now = nowSlot();
  const openedSlot = msToSlot(d.openedMs);
  const dueSlot = msToSlot(deadline(d));
  if (!late) {
    if (tip < openedSlot) return null;
    const lowerSlot = Math.max(openedSlot, tip - 30);
    const upperSlot = Math.min(dueSlot, now + 150);
    // Too close to the deadline to land on time (blocks ~20 s). 10-member run: 45 s, so fewer payers sit idle waiting for the late window.
    if (upperSlot < now + (process.env.ORBIT_RUN === "10" ? 45 : 90)) return null;
    return { lowerSlot, upperSlot };
  }
  if (tip <= dueSlot) return null;
  const lowerSlot = Math.max(dueSlot + 1, tip - 30);
  return { lowerSlot, upperSlot: Math.min(lowerSlot + MAX_RANGE_MS / 1000, now + 150) };
}

export async function contribute(member: Party, script: CircleScript, live: Live, w: Window) {
  const d = live.circle;
  const flag = slotToMs(w.upperSlot) <= deadline(d) ? 1 : 2;
  const next = afterContribute(d, member.pkh, flag);
  const built = await spendCircle({ payer: member, script, live, redeemer: Contribute(member.pkh), next, requiredSigner: member.pkh, ...w });
  return { ...built, flag, next };
}

/** Settle is allowed once everyone paid, or from deadline + grace. Null if not yet. */
export async function settleWindow(d: Circle): Promise<Window | null> {
  const tip = await tipSlot();
  const earliest = allPaid(d) ? msToSlot(d.openedMs) : msToSlot(deadline(d) + d.graceMs - 1) + 1;
  if (tip < earliest) return null;
  const lowerSlot = Math.max(earliest, tip - 30);
  return { lowerSlot, upperSlot: Math.min(nowSlot() + SHORT_S, lowerSlot + MAX_RANGE_MS / 1000) };
}

export async function settle(payer: Party, recipient: Party, script: CircleScript, live: Live, w: Window) {
  const d = live.circle;
  if (d.members[d.round]!.pkh !== recipient.pkh) throw new Error("Wrong recipient");
  const s = settleRound(d, slotToMs(w.upperSlot));
  const built = await spendCircle({ payer, script, live, redeemer: Settle(), next: s.next, payments: [{ address: recipient.address, lovelace: s.payout }], ...w });
  return { ...built, ...s };
}

export async function close(payer: Party, members: Party[], organiser: Party, script: CircleScript, live: Live) {
  const d = live.circle;
  const w = await nowWindow();
  const payments = [
    ...d.members.map((m, i) => ({ address: members[i]!.address, lovelace: m.deposit })),
    { address: organiser.address, lovelace: d.pool + ANCHOR },
  ];
  const built = await spendCircle({ payer, script, live, redeemer: Close(), payments, burn: true, ...w });
  return { ...built, payments };
}
