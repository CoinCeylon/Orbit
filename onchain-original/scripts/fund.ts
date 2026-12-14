/**
 * Tops up the four members from the organiser (member10, which holds the
 * faucet tADA) in one transaction, so each has 60 tADA: deposit 5 + four
 * contributions 20 + fees + a separate collateral output. Each member gets
 * two outputs so one can always serve as collateral.
 */
import { MeshTxBuilder } from "@meshsdk/core";
import { loadParties } from "../src/wallets.js";
import { explorerTx, provider } from "../src/provider.js";
import { nowSlot } from "../src/original.js";
import { log, waitForTx } from "../src/evidence.js";

const { members, organiser } = await loadParties();
const bal = async (p: (typeof members)[number]) =>
  (await p.wallet.getUtxos()).reduce((s, u) => s + Number(u.output.amount.find(a => a.unit === "lovelace")?.quantity ?? 0), 0);
const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
let any = false;
for (const m of members) {
  const have = await bal(m);
  if (have >= 60_000_000) { log(`${m.name} has ${(have / 1e6).toFixed(2)} tADA: ok`); continue; }
  const need = 60_000_000 - have;
  tx.txOut(m.address, [{ unit: "lovelace", quantity: String(Math.max(need - 10_000_000, 5_000_000)) }]);
  tx.txOut(m.address, [{ unit: "lovelace", quantity: "10000000" }]);
  log(`${m.name}: +${(Math.max(need - 10_000_000, 5_000_000) / 1e6 + 10).toFixed(2)} tADA`);
  any = true;
}
if (!any) process.exit(0);
const orgHas = await bal(organiser);
if (orgHas < 300_000_000) { console.error(`Organiser has only ${(orgHas / 1e6).toFixed(2)} tADA`); process.exit(1); }
const upperSlot = nowSlot() + 600;
tx.invalidHereafter(upperSlot).changeAddress(organiser.address).selectUtxosFrom(await organiser.wallet.getUtxos());
const hash = await provider.submitTx(await organiser.wallet.signTx(await tx.complete(), false));
log(`submitted ${explorerTx(hash)}`);
if (!(await waitForTx(hash, upperSlot))) throw new Error("Funding transaction expired; run again");
log("confirmed");
