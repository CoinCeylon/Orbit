/**
 * Funds members 1-9 from the funder (member10) in ONE transaction, no wallet app.
 *
 * Member n pays n contributions (5 tADA each) before receiving the 50 tADA pot
 * in round n, plus about 0.5 tADA fee per transaction. So member n gets
 * 5n + 20 tADA (the extra covers fees and a collateral UTxO). Members who
 * already have enough are skipped. The funder keeps the rest for the bond,
 * the reserve and its own contributions.
 */
import { MeshTxBuilder } from "@meshsdk/core";
import { loadMembers } from "../src/wallets.js";
import { explorerTx, provider } from "../src/provider.js";
import { nowSlot } from "../src/orbit.js";
import { log, waitForTx } from "../src/evidence.js";

const members = await loadMembers();
const funder = members[9]!;
const balance = async (m: (typeof members)[number]) =>
  (await m.wallet.getUtxos()).reduce((s, u) => s + Number(u.output.amount.find(a => a.unit === "lovelace")?.quantity ?? 0), 0);

const outputs: { name: string; address: string; lovelace: number }[] = [];
for (const m of members.slice(0, 9)) {
  const target = (5 * m.slot + 20) * 1_000_000;
  const have = await balance(m);
  if (have < target) outputs.push({ name: m.name, address: m.address, lovelace: target - have });
}
const needed = outputs.reduce((s, o) => s + o.lovelace, 0);
const funderHas = await balance(funder);
const FUNDER_KEEPS = 230_000_000; // bond 2 + reserve 135 + 10 x 5 contributions + fees
log(`funder has ${(funderHas / 1e6).toFixed(2)} tADA; members need ${(needed / 1e6).toFixed(2)}; funder must keep ${FUNDER_KEEPS / 1e6}`);
if (!outputs.length) {
  log("All members already funded.");
  process.exit(0);
}
if (funderHas < needed + FUNDER_KEEPS + 2_000_000) {
  console.error(`\nNot enough tADA. Request Preprod tADA from the faucet for the funder:\n  ${funder.address}`);
  process.exit(1);
}
const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
for (const o of outputs) tx.txOut(o.address, [{ unit: "lovelace", quantity: String(o.lovelace) }]);
const upperSlot = nowSlot() + 600;
tx.invalidHereafter(upperSlot).changeAddress(funder.address).selectUtxosFrom(await funder.wallet.getUtxos());
const signed = await funder.wallet.signTx(await tx.complete(), false);
const hash = await provider.submitTx(signed);
for (const o of outputs) log(`  ${o.name} +${(o.lovelace / 1e6).toFixed(2)} tADA`);
log(`submitted ${explorerTx(hash)}`);
if (!(await waitForTx(hash, upperSlot))) throw new Error("Funding transaction expired; run again");
log("confirmed");
