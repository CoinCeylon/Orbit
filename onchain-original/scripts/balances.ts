import { loadParties } from "../src/wallets.js";
import { explorerAddress } from "../src/provider.js";
const { members, organiser } = await loadParties();
for (const p of [...members, organiser]) {
  const utxos = await p.wallet.getUtxos();
  const l = utxos.reduce((s, u) => s + Number(u.output.amount.find(a => a.unit === "lovelace")?.quantity ?? 0), 0);
  console.log(`${p.name.padEnd(10)} ${(l / 1e6).toFixed(2).padStart(10)} tADA  (${utxos.length} UTxOs)  ${explorerAddress(p.address)}`);
}
