import { randomUUID } from "node:crypto";
import { Address, Ed25519Signature, PublicKey } from "@emurgo/cardano-serialization-lib-nodejs";
import { COSEKey, COSESign1, Int, Label } from "@emurgo/cardano-message-signing-nodejs";
import { appOrigin, randomToken } from "./config";
import { database, audit } from "./db";
import { OrbitError } from "./circles";

type Challenge = { id: string; address: string; payload: string; expires_at: Date };
const integerLabel = (value: number) => Label.new_int(Int.new_i32(value));

function addressDetails(hex: string) {
  if (!/^(?:[0-9a-f]{2}){29,128}$/.test(hex)) throw new OrbitError("Use a Cardano testnet payment address.");
  try {
    const address = Address.from_hex(hex);
    const credential = address.payment_cred()?.to_keyhash();
    if (address.network_id() !== 0 || !credential) throw new Error("Expected a testnet key address");
    return { address, credential: credential.to_hex() };
  } catch {
    throw new OrbitError("Use a Cardano testnet payment address controlled by your Cardano wallet.");
  }
}

export function validateWalletSignature(challenge: Pick<Challenge, "address" | "payload">, signatureHex: string, keyHex: string) {
  try {
    const { credential } = addressDetails(challenge.address);
    const sign = COSESign1.from_bytes(Buffer.from(signatureHex, "hex"));
    const key = COSEKey.from_bytes(Buffer.from(keyHex, "hex"));
    const headers = sign.headers().protected().deserialized_headers();
    const signedAddress = headers.header(Label.new_text("address"))?.as_bytes();
    const payload = sign.payload();
    const publicKeyBytes = key.header(integerLabel(-2))?.as_bytes();
    if (headers.algorithm_id()?.as_int()?.as_i32() !== -8 || !signedAddress || !payload || !publicKeyBytes) return false;
    if (!Buffer.from(signedAddress).equals(Buffer.from(challenge.address, "hex")) ||
        !Buffer.from(payload).equals(Buffer.from(challenge.payload, "hex"))) return false;
    const publicKey = PublicKey.from_bytes(publicKeyBytes);
    return publicKey.hash().to_hex() === credential &&
      publicKey.verify(sign.signed_data().to_bytes(), Ed25519Signature.from_bytes(sign.signature()));
  } catch {
    return false;
  }
}

export async function cardanoChallenge(user: string, address: string) {
  addressDetails(address);
  const db = await database();
  return db.transaction(async (sql) => {
    await sql("SELECT id FROM orbit_user WHERE id=$1 FOR UPDATE", [user]);
    await sql("DELETE FROM wallet_challenge WHERE user_id=$1 AND expires_at<=now()", [user]);
    const [active] = await sql<{ n: number }>("SELECT count(*)::int AS n FROM wallet_challenge WHERE user_id=$1", [user]);
    if (active.n >= 6) throw new OrbitError("Please wait a few minutes before requesting another wallet signature.");
    const id = randomUUID();
    const expires = new Date(Date.now() + 5 * 60_000);
    const message = [
      "Orbit testnet wallet link", "Origin: " + appOrigin, "Account: " + user,
      "Address: " + address, "Nonce: " + randomToken(), "Expires: " + expires.toISOString(),
    ].join("\n");
    const payload = Buffer.from(message, "utf8").toString("hex");
    await sql("INSERT INTO wallet_challenge(id,user_id,address,payload,expires_at) VALUES ($1,$2,$3,$4,$5)", [id, user, address, payload, expires]);
    return { id, payload };
  });
}

export async function linkCardano(user: string, challengeId: string, signature: string, key: string) {
  const db = await database();
  return db.transaction(async (sql) => {
    const [challenge] = await sql<Challenge>(
      "SELECT * FROM wallet_challenge WHERE id=$1 AND user_id=$2 AND expires_at>now() AND consumed_at IS NULL FOR UPDATE",
      [challengeId, user],
    );
    if (!challenge || !validateWalletSignature(challenge, signature, key)) throw new OrbitError("The wallet signature did not match this account’s current wallet request.");
    const { address } = addressDetails(challenge.address);
    const addr = address.to_bech32();
    const [existing] = await sql<{ user_id: string }>("SELECT user_id FROM wallet_link WHERE cardano_address=$1", [addr]);
    if (existing && existing.user_id !== user) throw new OrbitError("This wallet is already linked to an Orbit account.");
    await sql("INSERT INTO wallet_link(user_id,cardano_address) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET cardano_address=EXCLUDED.cardano_address,linked_at=now()", [user, addr]);
    await sql("UPDATE wallet_challenge SET consumed_at=now() WHERE id=$1", [challenge.id]);
    await audit(sql, user, "wallet.linked", user);
    return addr;
  });
}
