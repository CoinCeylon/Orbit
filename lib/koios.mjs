/**
 * THE ONE PLACE where Orbit reads Cardano Preprod chain data.
 *
 * Provider: Koios public API for Preprod. It needs no API key.
 * We do not use Blockfrost: it is shutting down (its Preprod service ends 30 Dec 2026).
 * To switch to another provider later (for example Demeter), change only this file.
 *
 * Rule: never swallow an error. A failed request, an unexpected reply or a
 * transaction Koios does not know about always throws. (Mesh's KoiosProvider
 * turns failures into empty results, which once made a funded wallet look empty.)
 */
import net from "node:net";
import { PlutusData, hash_plutus_data } from "@emurgo/cardano-serialization-lib-nodejs";

// Network fix. Node gives each IP address only 250 ms to connect ("happy
// eyeballs"). On networks with a broken IPv6 route and slow IPv4, every Koios
// request then fails with ETIMEDOUT. Allow 5 s per connection attempt.
if (net.getDefaultAutoSelectFamilyAttemptTimeout() < 5_000) net.setDefaultAutoSelectFamilyAttemptTimeout(5_000);

export const KOIOS_URL = process.env.ORBIT_KOIOS_URL || "https://preprod.koios.rest/api/v1";

export async function koios(path, body) {
  let response;
  try {
    response = await fetch(KOIOS_URL + path, {
      method: body ? "POST" : "GET",
      headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error("Could not reach Koios Preprod (" + (error.cause?.code || error.cause?.message || error.name) + ").");
  }
  if (!response.ok) throw new Error("Koios Preprod lookup " + path + " returned HTTP " + response.status + ".");
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Koios Preprod lookup " + path + " returned an unexpected reply.");
  return data;
}

/** Height of the newest Preprod block. */
export async function tipHeight() {
  const [tip] = await koios("/tip");
  if (!Number.isSafeInteger(tip?.block_height)) throw new Error("Koios Preprod returned no chain tip.");
  return tip.block_height;
}

/** Convert one Koios UTxO into the plain shape the checker reads. */
export function toUtxo(utxo, datums = {}) {
  const inline = utxo.inline_datum;
  return {
    address: utxo.payment_addr?.bech32,
    amount: [
      { unit: "lovelace", quantity: String(utxo.value) },
      ...(utxo.asset_list ?? []).map(asset => ({ unit: asset.policy_id + asset.asset_name, quantity: String(asset.quantity) })),
    ],
    // Koios sometimes sends an inline datum only as JSON (bytes: null). Then we
    // use the exact bytes looked up by its hash in fetchTransaction.
    inline_datum: inline ? inline.bytes ?? datums[utxo.datum_hash] ?? null : null,
  };
}

/**
 * A confirmed transaction's block height and its spent inputs and created
 * outputs. Collateral and reference inputs are not included: Koios lists them
 * separately, and they never move the Orbit state.
 */
export async function fetchTransaction(hash) {
  const [tx] = await koios("/tx_info", { _tx_hashes: [hash], _inputs: true, _assets: true });
  if (!tx) throw new Error("Transaction " + hash + " is not on Cardano Preprod (wrong hash or network, or not in a block yet).");
  const datums = await inlineDatumBytes([...tx.inputs, ...tx.outputs]);
  return {
    blockHeight: tx.block_height,
    inputs: tx.inputs.map(u => toUtxo(u, datums)),
    outputs: tx.outputs.map(u => toUtxo(u, datums)),
  };
}

/**
 * Exact inline-datum bytes for UTxOs where Koios sent the datum only as JSON
 * (bytes: null), looked up by datum hash. Returns { datumHash: hexBytes }.
 */
export async function inlineDatumBytes(utxos) {
  const missing = [...new Set(utxos.filter(u => u.inline_datum && !u.inline_datum.bytes && u.datum_hash).map(u => u.datum_hash))];
  const datums = {};
  if (!missing.length) return datums;
  for (const datum of await koios("/datum_info", { _datum_hashes: missing })) {
    // Only accept bytes that really hash to the datum hash recorded on chain.
    if (typeof datum.bytes === "string" && hash_plutus_data(PlutusData.from_hex(datum.bytes)).to_hex() === datum.datum_hash) {
      datums[datum.datum_hash] = datum.bytes;
    }
  }
  return datums;
}

/**
 * Unspent outputs at an address, in Koios's shape, with any JSON-only inline
 * datum replaced by its exact bytes (inline_datum.bytes is always filled).
 * An empty list means the address really holds nothing: errors throw.
 */
export async function fetchAddressUtxos(address) {
  const utxos = await koios("/address_utxos", { _addresses: [address], _extended: true });
  const datums = await inlineDatumBytes(utxos);
  return utxos.map(u => {
    if (!u.inline_datum || u.inline_datum.bytes) return u;
    const bytes = datums[u.datum_hash];
    if (!bytes) throw new Error("Could not get the inline datum bytes of UTxO " + u.tx_hash + "#" + u.tx_index + ".");
    return { ...u, inline_datum: { ...u.inline_datum, bytes } };
  });
}

/** Number of confirmations of a transaction (0 if Koios has not seen it in a block). */
export async function confirmations(hash) {
  const [status] = await koios("/tx_status", { _tx_hashes: [hash] });
  return Number.isSafeInteger(status?.num_confirmations) ? status.num_confirmations : 0;
}

/** Submit a signed transaction (CBOR hex). Returns its hash; a rejection throws with the node's reason. */
export async function submitTx(cborHex) {
  let response;
  try {
    response = await fetch(KOIOS_URL + "/submittx", {
      method: "POST",
      headers: { "content-type": "application/cbor", accept: "application/json" },
      body: Buffer.from(cborHex, "hex"),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new Error("Could not reach Koios Preprod (" + (error.cause?.code || error.cause?.message || error.name) + ").");
  }
  const text = await response.text();
  if (response.status !== 202) throw new Error("Koios Preprod rejected the transaction (HTTP " + response.status + "): " + text.slice(0, 2000));
  return JSON.parse(text);
}
