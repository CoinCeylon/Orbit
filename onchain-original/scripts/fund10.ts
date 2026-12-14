/** 10-member run: member J (holds faucet tADA) funds the new organiser and tops up E and F. */
import { MeshTxBuilder } from "@meshsdk/core";
import { loadParties10 } from "../src/wallets.js";
import { explorerTx, provider } from "../src/provider.js";
import { nowSlot } from "../src/original.js";
import { log, waitForTx } from "../src/evidence.js";
const { members, organiser } = await loadParties10();
const J = members[9]!;
const ada = (n: number) => [{ unit: "lovelace", quantity: String(n * 1_000_000) }];
const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
tx.txOut(organiser.address, ada(50)).txOut(organiser.address, ada(10))
  .txOut(members[4]!.address, ada(20)).txOut(members[5]!.address, ada(15));
const upperSlot = nowSlot() + 600;
tx.invalidHereafter(upperSlot).changeAddress(J.address).selectUtxosFrom(await J.wallet.getUtxos());
const hash = await provider.submitTx(await J.wallet.signTx(await tx.complete(), false));
log(`funding submitted ${explorerTx(hash)}`);
if (!(await waitForTx(hash, upperSlot))) throw new Error("funding expired");
log("funding confirmed");
