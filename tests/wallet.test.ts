import assert from "node:assert/strict";
import { test } from "node:test";
import { Credential, EnterpriseAddress, PrivateKey } from "@emurgo/cardano-serialization-lib-nodejs";
import { CBORValue, COSEKey, COSESign1Builder, HeaderMap, Headers, Int, Label, ProtectedHeaderMap } from "@emurgo/cardano-message-signing-nodejs";
import { validateWalletSignature } from "../lib/cardano-wallet";

const numeric = (n: number) => Label.new_int(Int.new_i32(n));

test("Cardano linkage verifies the signed nonce and payment credential", () => {
  const privateKey = PrivateKey.generate_ed25519();
  const publicKey = privateKey.to_public();
  const testAddress = EnterpriseAddress.new(0, Credential.from_keyhash(publicKey.hash())).to_address();
  const payload = Buffer.from("Orbit testnet link challenge");
  const protectedHeaders = HeaderMap.new();
  protectedHeaders.set_algorithm_id(numeric(-8));
  protectedHeaders.set_header(Label.new_text("address"), CBORValue.new_bytes(testAddress.to_bytes()));
  const coseHeaders = Headers.new(ProtectedHeaderMap.new(protectedHeaders), HeaderMap.new());
  const builder = COSESign1Builder.new(coseHeaders, payload, false);
  const signature = privateKey.sign(builder.make_data_to_sign().to_bytes()).to_bytes();
  const message = Buffer.from(builder.build(signature).to_bytes()).toString("hex");
  const coseKey = COSEKey.new(numeric(1));
  coseKey.set_header(numeric(-2), CBORValue.new_bytes(publicKey.as_bytes()));
  const key = Buffer.from(coseKey.to_bytes()).toString("hex");

  const challenge = { address: testAddress.to_hex(), payload: payload.toString("hex") };
  assert.equal(validateWalletSignature(challenge, message, key), true);
  assert.equal(validateWalletSignature({ ...challenge, payload: "0001" }, message, key), false);
  const mainnet = EnterpriseAddress.new(1, Credential.from_keyhash(publicKey.hash())).to_address();
  assert.equal(validateWalletSignature({ ...challenge, address: mainnet.to_hex() }, message, key), false);
});
