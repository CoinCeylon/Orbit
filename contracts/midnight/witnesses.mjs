import { CompactTypeBytes, persistentHash } from "@midnight-ntwrk/compact-runtime";

export function receiptCommitment(secret) {
  if (!(secret instanceof Uint8Array) || secret.length !== 32) {
    throw new Error("An Orbit issuer or holder key must contain 32 random bytes.");
  }
  return persistentHash(new CompactTypeBytes(32), secret);
}

function secret(state, name) {
  const value = state?.[name];
  if (!(value instanceof Uint8Array) || value.length !== 32) {
    throw new Error("This circuit requires the local " + name + ".");
  }
  return value;
}

export const witnesses = {
  issuerKey({ privateState }) {
    return [privateState, secret(privateState, "issuerKey")];
  },
  holderKey({ privateState }) {
    return [privateState, secret(privateState, "holderKey")];
  },
  holderPath({ privateState, ledger }) {
    const leaf = receiptCommitment(secret(privateState, "holderKey"));
    const path = ledger.receipts.findPathForLeaf(leaf);
    if (!path) throw new Error("The holder's commitment is absent from the receipt tree.");
    return [privateState, path];
  },
};
