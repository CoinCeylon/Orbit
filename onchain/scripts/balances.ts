/** Shows each member wallet's tADA balance (read from Koios Preprod; errors are reported, never shown as 0). */
import { loadMembers } from "../src/wallets.js";
import { explorerAddress } from "../src/provider.js";

for (const m of await loadMembers()) {
  const utxos = await m.wallet.getUtxos();
  const lovelace = utxos.reduce((s, u) => s + Number(u.output.amount.find(a => a.unit === "lovelace")?.quantity ?? 0), 0);
  console.log(`${m.name}${m.slot === 10 ? " (funder)" : "         "} ${(lovelace / 1e6).toFixed(2).padStart(10)} tADA  (${utxos.length} UTxOs)  ${explorerAddress(m.address)}`);
}
