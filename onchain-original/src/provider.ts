/**
 * How the onchain scripts talk to Cardano Preprod.
 *
 * All chain reads and submits go through ../../lib/koios.mjs, the project's
 * ONE Koios module (no API key; Blockfrost is not used). This file only adapts
 * it to the interfaces Mesh expects.
 *
 * Why not Mesh's KoiosProvider as-is? Its fetchAddressUTxOs turns every error
 * into an empty list (a funded wallet then looks empty), and it reads inline
 * datums only from a field Koios sometimes leaves null. We override those
 * methods with strict versions. We keep KoiosProvider for evaluateTx: it asks
 * Koios's Ogmios endpoint how much CPU/memory each script needs, and throws
 * with the script's error message if the validator says no.
 */
import { KoiosProvider, type UTxO } from "@meshsdk/core";
import { fetchAddressUtxos, submitTx, type KoiosUtxo } from "../../lib/koios.mjs";

export const NETWORK_ID = 0 as const; // 0 = testnet

function toMeshUtxo(u: KoiosUtxo): UTxO {
  return {
    input: { txHash: u.tx_hash, outputIndex: u.tx_index },
    output: {
      address: u.address,
      amount: [
        { unit: "lovelace", quantity: String(u.value) },
        ...(u.asset_list ?? []).map(a => ({ unit: a.policy_id + a.asset_name, quantity: String(a.quantity) })),
      ],
      dataHash: u.datum_hash ?? undefined,
      plutusData: u.inline_datum?.bytes ?? undefined,
    },
  };
}

class StrictKoiosProvider extends KoiosProvider {
  constructor() {
    // No token: an empty Authorization header makes Koios answer 403.
    super("preprod", undefined as unknown as string);
  }
  override async fetchAddressUTxOs(address: string, asset?: string): Promise<UTxO[]> {
    const utxos = (await fetchAddressUtxos(address)).map(toMeshUtxo);
    return asset ? utxos.filter(u => u.output.amount.some(a => a.unit === asset)) : utxos;
  }
  override async submitTx(tx: string): Promise<string> {
    return submitTx(tx);
  }
}

export const provider = new StrictKoiosProvider();

export const explorerTx = (hash: string) => `https://preprod.cardanoscan.io/transaction/${hash}`;
export const explorerAddress = (address: string) => `https://preprod.cardanoscan.io/address/${address}`;
