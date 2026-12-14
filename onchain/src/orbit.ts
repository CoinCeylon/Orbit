/**
 * Builds the transactions that the Orbit validator (contracts/cardano-v0/validators/orbit.ak)
 * checks. Four kinds:
 *
 *   open        mint the ORBIT state token and lock bond + reserve with the first State datum
 *   contribute  one member pays 5 tADA into the state UTxO (on time or late)
 *   settle      after the deadline, pay the 50 tADA pot to this round's recipient
 *               (the reserve covers missed payments) and open the next round
 *   settle (round 10) the same, but burn the token and return reserve + bond to the funder
 *
 * The rules below mirror contracts/cardano-v0/lib/orbit_rules.ak. If the two ever
 * disagree, the validator rejects the transaction: the chain is the final judge.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  MeshTxBuilder,
  applyParamsToScript,
  deserializeDatum,
  mConStr0,
  mConStr2,
  resolveScriptHash,
  serializePlutusScript,
  type Asset,
  type Data,
  type UTxO,
} from "@meshsdk/core";
import { NETWORK_ID, provider } from "./provider.js";
import { koios } from "../../lib/koios.mjs";
import type { Member } from "./wallets.js";

// ---------------------------------------------------------------------------
// Constants (must match orbit_rules.ak / orbit.ak)
// ---------------------------------------------------------------------------
export const SIZE = 10;
export const CONTRIBUTION = 5_000_000; // 5 tADA
export const POT = 50_000_000; // 10 x 5 tADA
export const MARKER_HEX = "4f52424954"; // "ORBIT"
export const MAX_RANGE_MS = 300_000; // a tx may be valid for at most 5 minutes

export const minimumReserve = (round: number) => CONTRIBUTION * round * (SIZE - round);
export const amountPaid = (payments: number[]) => payments.filter(p => p > 0).length * CONTRIBUTION;

// ---------------------------------------------------------------------------
// Time: Preprod slots <-> POSIX milliseconds (1 slot = 1 s)
// The validator sees a tx's validity range in ms; we set it in slots.
// ---------------------------------------------------------------------------
const ZERO_TIME = 1_655_769_600_000;
const ZERO_SLOT = 86_400;
export const slotToMs = (slot: number) => ZERO_TIME + (slot - ZERO_SLOT) * 1000;
export const msToSlot = (ms: number) => ZERO_SLOT + Math.floor((ms - ZERO_TIME) / 1000);
export const nowSlot = () => msToSlot(Date.now());

/**
 * Slot of the newest block. A node checks a tx's LOWER bound against its own
 * tip, not the wall clock: between blocks (~20 s on Preprod) the tip lags, so a
 * lower bound of "now" is rejected as OutsideValidityInterval. Lower bounds
 * are therefore never later than this.
 */
export async function tipSlot(): Promise<number> {
  const [tip] = await koios("/tip");
  if (!Number.isSafeInteger(tip?.abs_slot)) throw new Error("Koios returned no tip slot");
  return tip.abs_slot;
}

// ---------------------------------------------------------------------------
// Script: the compiled validator with its `seed` parameter applied
// ---------------------------------------------------------------------------
const BLUEPRINT = join(dirname(fileURLToPath(import.meta.url)), "../../contracts/cardano-v0/plutus.json");

export type Seed = { txHash: string; outputIndex: number };
export type OrbitScript = { seed: Seed; cbor: string; policy: string; address: string; unit: string };

/**
 * One script = mint policy + spend validator. The seed (a UTxO the funder
 * spends when opening) makes the policy unique, so only one ORBIT token can
 * ever exist for this circle. Policy id = script hash; the state lives at the
 * script's own address (no stake part, as `from_script(policy)` requires).
 */
export function orbitScript(seed: Seed): OrbitScript {
  const blueprint = JSON.parse(readFileSync(BLUEPRINT, "utf8"));
  const v = blueprint.validators.find((x: any) => x.title === "orbit.orbit.spend");
  if (!v) throw new Error("orbit.orbit.spend not found in plutus.json (run aiken build)");
  // OutputReference = Constr 0 [transaction_id, output_index]
  const cbor = applyParamsToScript(v.compiledCode, [mConStr0([seed.txHash, seed.outputIndex])]);
  const policy = resolveScriptHash(cbor, "V3");
  const { address } = serializePlutusScript({ code: cbor, version: "V3" }, undefined, NETWORK_ID);
  return { seed, cbor, policy, address, unit: policy + MARKER_HEX };
}

// ---------------------------------------------------------------------------
// Datum: the State record, field order exactly as in orbit.ak
// ---------------------------------------------------------------------------
export type State = {
  members: string[]; // payment key hashes, in payout order
  funder: string;
  agreementHash: string; // 32 bytes hex
  bond: number;
  reserve: number;
  round: number; // 1..10
  openedMs: number;
  paymentWindowMs: number;
  graceMs: number;
  payments: number[]; // per slot: 0 = not paid, 1 = on time, 2 = late
};

export const stateToData = (s: State): Data =>
  mConStr0([s.members, s.funder, s.agreementHash, s.bond, s.reserve, s.round, s.openedMs, s.paymentWindowMs, s.graceMs, s.payments]);

export function stateFromCbor(cbor: string): State {
  const f: any[] = (deserializeDatum(cbor) as any).fields;
  const int = (x: any) => Number(x.int);
  return {
    members: f[0].list.map((x: any) => x.bytes),
    funder: f[1].bytes,
    agreementHash: f[2].bytes,
    bond: int(f[3]),
    reserve: int(f[4]),
    round: int(f[5]),
    openedMs: int(f[6]),
    paymentWindowMs: int(f[7]),
    graceMs: int(f[8]),
    payments: f[9].list.map(int),
  };
}

export const dueMs = (s: State) => s.openedMs + s.paymentWindowMs;
/** Lovelace the state UTxO must hold: exactly bond + reserve + payments so far. */
export const stateLovelace = (s: State) => s.bond + s.reserve + amountPaid(s.payments);

/** Mirror of covered_amount: how much the reserve must add, or null if the round cannot settle. */
export function coveredAmount(s: State): number | null {
  const stillWaiting = s.payments.slice(s.round - 1); // this round's recipient and everyone after
  const draw = POT - amountPaid(s.payments);
  if (stillWaiting.includes(0) || s.reserve - draw < minimumReserve(s.round)) return null;
  return draw;
}

export const agreementHash = (text: string) => createHash("sha256").update(text).digest("hex");

// Redeemers (constructor order as in OrbitAction)
const Contribute = (slotIndex: number) => mConStr0([slotIndex]);
const Settle = () => mConStr2([]);
const MintAny = () => mConStr0([]); // the mint handler ignores its redeemer

// ---------------------------------------------------------------------------
// Chain helpers
// ---------------------------------------------------------------------------
export type Live = { utxo: UTxO; state: State };

/** The live state UTxO: at the script address and holding the ORBIT token. */
export async function fetchLive(script: OrbitScript): Promise<Live | undefined> {
  const utxos = await provider.fetchAddressUTxOs(script.address, script.unit);
  if (utxos.length > 1) throw new Error("More than one ORBIT state UTxO: unexpected");
  const utxo = utxos[0];
  if (!utxo) return undefined;
  if (!utxo.output.plutusData) throw new Error("State UTxO has no inline datum");
  return { utxo, state: stateFromCbor(utxo.output.plutusData) };
}

const lovelaceOf = (amount: Asset[]) => Number(amount.find(a => a.unit === "lovelace")?.quantity ?? 0);
const ada = (lovelace: number): Asset[] => [{ unit: "lovelace", quantity: String(lovelace) }];
const stateValue = (script: OrbitScript, s: State): Asset[] => [
  { unit: "lovelace", quantity: String(stateLovelace(s)) },
  { unit: script.unit, quantity: "1" },
];

function builder() {
  // Script costs are evaluated by Koios's Ogmios endpoint against the real chain.
  return new MeshTxBuilder({ fetcher: provider, submitter: provider, evaluator: provider });
}

/** Collateral (only taken if a script fails): a plain-ADA UTxO of 5+ tADA. */
function collateral(utxos: UTxO[]): UTxO {
  const c = utxos
    .filter(u => u.output.amount.length === 1 && lovelaceOf(u.output.amount) >= 5_000_000)
    .sort((a, b) => lovelaceOf(a.output.amount) - lovelaceOf(b.output.amount))[0];
  if (!c) throw new Error("No plain-ADA UTxO of 5+ tADA for collateral");
  return c;
}

export type Built = { txHash: string; upperSlot: number; lowerSlot: number };

async function signAndSubmit(signers: Member[], unsigned: string): Promise<string> {
  let tx = unsigned;
  for (const m of signers) tx = await m.wallet.signTx(tx, true);
  return provider.submitTx(tx);
}

// ---------------------------------------------------------------------------
// 1. Open the circle: mint the token, lock bond + reserve, all 10 sign
// ---------------------------------------------------------------------------
export async function openCircle(opts: {
  members: Member[];
  funder: Member;
  bond: number;
  reserve: number;
  paymentWindowMs: number;
  graceMs: number;
  agreement: string;
  /** Build, evaluate (Koios/Ogmios) and sign, but do not submit. */
  dryRun?: boolean;
}): Promise<Built & { script: OrbitScript; state: State; signedTx?: string }> {
  const { members, funder } = opts;
  const utxos = await funder.wallet.getUtxos();
  if (!utxos.length) throw new Error(`${funder.name} has no UTxOs`);
  // The seed: the funder's largest UTxO. Spending it is what makes the token one-of-a-kind.
  const seedUtxo = [...utxos].sort((a, b) => lovelaceOf(b.output.amount) - lovelaceOf(a.output.amount))[0]!;
  const script = orbitScript({ txHash: seedUtxo.input.txHash, outputIndex: seedUtxo.input.outputIndex });

  // Validity range: from 60 s ago to 90 s ahead. The validator stores the
  // upper bound as opened_ms: round 1 starts when this tx can no longer be pending.
  const lowerSlot = nowSlot() - 60;
  const upperSlot = nowSlot() + 90;
  const state: State = {
    members: members.map(m => m.pkh),
    funder: funder.pkh,
    agreementHash: agreementHash(opts.agreement),
    bond: opts.bond,
    reserve: opts.reserve,
    round: 1,
    openedMs: slotToMs(upperSlot),
    paymentWindowMs: opts.paymentWindowMs,
    graceMs: opts.graceMs,
    payments: Array(SIZE).fill(0),
  };

  const coll = collateral(utxos);
  const tx = builder()
    .txIn(seedUtxo.input.txHash, seedUtxo.input.outputIndex, seedUtxo.output.amount, seedUtxo.output.address)
    .mintPlutusScriptV3()
    .mint("1", script.policy, MARKER_HEX)
    .mintingScript(script.cbor)
    .mintRedeemerValue(MintAny())
    .txOut(script.address, stateValue(script, state))
    .txOutInlineDatumValue(stateToData(state))
    .invalidBefore(lowerSlot)
    .invalidHereafter(upperSlot)
    .txInCollateral(coll.input.txHash, coll.input.outputIndex, coll.output.amount, coll.output.address)
    .changeAddress(funder.address)
    .selectUtxosFrom(utxos.filter(u => u !== seedUtxo));
  // The validator requires every member's signature on the opening transaction.
  for (const m of members) tx.requiredSignerHash(m.pkh);

  const unsigned = await tx.complete();
  if (opts.dryRun) {
    let signedTx = unsigned;
    for (const m of members) signedTx = await m.wallet.signTx(signedTx, true);
    return { txHash: "", lowerSlot, upperSlot, script, state, signedTx };
  }
  const txHash = await signAndSubmit(members, unsigned);
  return { txHash, lowerSlot, upperSlot, script, state };
}

// ---------------------------------------------------------------------------
// Spend the state UTxO (shared by contribute and settle)
// ---------------------------------------------------------------------------
async function spendState(o: {
  payer: Member; // builds, pays the fee, signs
  script: OrbitScript;
  live: Live;
  redeemer: Data;
  next?: State; // continuing state; omitted at the final settlement
  payments?: { address: string; lovelace: number }[];
  requiredSigner?: string;
  burn?: boolean;
  lowerSlot: number;
  upperSlot: number;
}): Promise<Built> {
  const utxos = await o.payer.wallet.getUtxos();
  const coll = collateral(utxos);
  const u = o.live.utxo;
  const tx = builder()
    .spendingPlutusScriptV3()
    .txIn(u.input.txHash, u.input.outputIndex, u.output.amount, u.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(o.redeemer)
    .txInScript(o.script.cbor);
  if (o.next) tx.txOut(o.script.address, stateValue(o.script, o.next)).txOutInlineDatumValue(stateToData(o.next));
  for (const p of o.payments ?? []) tx.txOut(p.address, ada(p.lovelace));
  if (o.burn) {
    tx.mintPlutusScriptV3().mint("-1", o.script.policy, MARKER_HEX).mintingScript(o.script.cbor).mintRedeemerValue(MintAny());
  }
  if (o.requiredSigner) tx.requiredSignerHash(o.requiredSigner);
  tx.invalidBefore(o.lowerSlot)
    .invalidHereafter(o.upperSlot)
    .txInCollateral(coll.input.txHash, coll.input.outputIndex, coll.output.amount, coll.output.address)
    .changeAddress(o.payer.address)
    .selectUtxosFrom(utxos);
  const txHash = await signAndSubmit([o.payer], await tx.complete());
  return { txHash, lowerSlot: o.lowerSlot, upperSlot: o.upperSlot };
}

// ---------------------------------------------------------------------------
// 2. Contribute: a member pays 5 tADA for this round
// ---------------------------------------------------------------------------
/**
 * The validity range decides on time vs late:
 *   on time: the whole range is inside [opened, due]          -> payment flag 1
 *   late:    the whole range starts strictly after due         -> payment flag 2
 * A range that straddles the deadline is rejected by the validator, so we never build one.
 */
export function contributionWindow(s: State, late: boolean, tip: number): { lowerSlot: number; upperSlot: number } | null {
  const now = nowSlot();
  const openedSlot = msToSlot(s.openedMs); // opened_ms is always a whole slot
  const dueSlot = msToSlot(dueMs(s)); // slot whose time == due
  if (!late) {
    if (tip < openedSlot) return null; // round not open yet (on chain)
    const lowerSlot = Math.max(openedSlot, tip - 60);
    const upperSlot = Math.min(dueSlot, lowerSlot + MAX_RANGE_MS / 1000, now + 180);
    if (upperSlot < now + 40) return null; // too close to the deadline to be included on time
    return { lowerSlot, upperSlot };
  }
  if (tip <= dueSlot) return null; // not late yet (on chain)
  const lowerSlot = Math.max(dueSlot + 1, tip - 60);
  return { lowerSlot, upperSlot: Math.min(lowerSlot + MAX_RANGE_MS / 1000, now + 180) };
}

export async function contribute(member: Member, script: OrbitScript, live: Live, window: { lowerSlot: number; upperSlot: number }) {
  const s = live.state;
  const slotIndex = member.slot - 1;
  if (s.members[slotIndex] !== member.pkh) throw new Error(`${member.name} is not in slot ${member.slot}`);
  if (s.payments[slotIndex] !== 0) throw new Error(`${member.name} already paid this round`);
  const flag = slotToMs(window.upperSlot) <= dueMs(s) ? 1 : 2;
  const next: State = { ...s, payments: s.payments.map((p, i) => (i === slotIndex ? flag : p)) };
  const built = await spendState({
    payer: member,
    script,
    live,
    redeemer: Contribute(slotIndex),
    next, // state value grows by exactly 5 tADA, paid from the member's wallet
    requiredSigner: member.pkh,
    ...window,
  });
  return { ...built, flag, next };
}

// ---------------------------------------------------------------------------
// 3. Settle: pay the pot to this round's recipient
// ---------------------------------------------------------------------------
export function settleWindow(s: State, tip: number): { lowerSlot: number; upperSlot: number } | null {
  const earliest = msToSlot(dueMs(s) + s.graceMs - 1) + 1; // first slot with time >= due + grace
  const now = nowSlot();
  if (tip < earliest) return null;
  const lowerSlot = Math.max(earliest, tip - 60);
  // The upper bound becomes the next round's opened_ms: keep it short so the next round starts soon.
  return { lowerSlot, upperSlot: now + 75 };
}

export async function settle(payer: Member, recipient: Member, funder: Member, script: OrbitScript, live: Live, window: { lowerSlot: number; upperSlot: number }) {
  const s = live.state;
  const draw = coveredAmount(s);
  if (draw === null) throw new Error(`Round ${s.round} cannot settle yet (unpaid recipient/later member, or reserve floor)`);
  if (s.members[s.round - 1] !== recipient.pkh) throw new Error("Wrong recipient");
  const remaining = s.reserve - draw;

  if (s.round === SIZE) {
    // Final round: burn the token, pay the pot, return unused reserve + bond to the funder.
    const back = remaining + s.bond;
    const payments =
      recipient.pkh === funder.pkh
        ? [{ address: recipient.address, lovelace: POT + back }]
        : [{ address: recipient.address, lovelace: POT }, { address: funder.address, lovelace: back }];
    const built = await spendState({ payer, script, live, redeemer: Settle(), payments, burn: true, ...window });
    return { ...built, draw, next: undefined as State | undefined, returned: back };
  }
  const next: State = { ...s, round: s.round + 1, openedMs: slotToMs(window.upperSlot), reserve: remaining, payments: Array(SIZE).fill(0) };
  const built = await spendState({
    payer,
    script,
    live,
    redeemer: Settle(),
    next,
    payments: [{ address: recipient.address, lovelace: POT }],
    ...window,
  });
  return { ...built, draw, next, returned: 0 };
}
