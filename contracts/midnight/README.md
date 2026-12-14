# Orbit receipt contract on Midnight Preview

`orbit_receipt.compact` lets a member prove "I made an on-time Orbit payment" to a verifier **without revealing which payment or who they are**.

- **registerReceipt(commitment):** only the issuer can call it. The circuit checks the caller knows the issuer key whose hash is stored on the ledger. The issuer first checks the real Cardano settlement with `scripts/preprod-check.mjs` and only continues if the member is `eligible: true`. The commitment is `hash(holder key)`: it contains no name, address or Cardano transaction.
- **proveOnTime(request):** the holder proves in zero knowledge that a commitment made from their secret key is in the issued receipts tree. The key and the Merkle path stay private. Only the verifier's fresh request ID is disclosed and added to `verified`.
- **The app's `/verify/midnight` page** reads `verified` for a request from the deployed contract. Before trusting the answer, it checks that the contract's verifier keys match the packaged build.

## Deployed

| | |
|---|---|
| Network | Midnight Preview |
| Contract address | `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19` |
| Transactions | see [`../../docs/testnet-evidence.md`](../../docs/testnet-evidence.md) and `evidence.json` |

## Versions (Ledger 9 tested set)

| Component | Version |
|---|---|
| Compact toolchain / language | 0.36.1 / 0.28.0 (the `generated/` folder was compiled with these) |
| compact-runtime / compact-js | 0.21.0 / 3.0.2 |
| ledger-v9 | 1.0.2 |
| Midnight.js (`@midnightntwrk/midnight-js-*`) | 5.0.2 |
| Wallet SDK facade / shielded / unshielded / dust / hd | 5.0.1 / 4.0.1 / 4.0.1 / 5.1.0 / 4.0.0 |
| Proof server (Docker) | `midnightntwrk/proof-server:9.0.2` |
| Preview node | 2.1.101 |

## Run it (headless: no browser wallet, no Lace)

```
docker compose --profile midnight up -d proof-server      # from the repo root
cd contracts/midnight
npm ci
node scripts/wallet.mjs            # once: creates the wallet + issuer/holder keys in .env (git-ignored), prints the address
                                   # get tNIGHT for that address: https://faucet.preview.midnight.network/
node scripts/run-all.mjs <cardano settlement tx> <member address> <slot>
```

`run-all.mjs` does everything in one process, so the wallet syncs once:
1. Sync the wallet. The first sync scans the chain and takes a few minutes.
2. Register the tNIGHT for DUST, the fee resource.
3. Deploy the contract.
4. Run the Cardano eligibility check, then `registerReceipt`.
5. Run `proveOnTime` for a fresh random request.

`deploy.mjs`, `register.mjs` and `prove.mjs` do single steps.

## Files

| File | What it is |
|---|---|
| `orbit_receipt.compact`, `generated/` | The contract and its compiled output (JS, ZKIR, proving and verifying keys) |
| `witnesses.mjs` | The private inputs: issuer key, holder key, and the holder's Merkle path |
| `scripts/lib.mjs` | The headless wallet (Wallet SDK 2.x), secrets in `.env`, DUST registration, and the network fix |
| `scripts/contract.mjs` | Midnight.js providers (indexer, local proof server, LevelDB private state) and deploy/open helpers |
| `public-check.mjs` | The read-only verifier used by the app |
| `sdk.mjs` | The original browser-wallet adapter (not used by the headless scripts) |

## Notes

- **Secrets** (wallet seed, issuer key, holder key, private-state password) are only in `.env` (git-ignored, mode 600). The local private-state database `.midnight-private-state/` is git-ignored too.
- **Network fix:** Node gives each IP address only 250 ms to connect. On networks with a broken IPv6 route and slow IPv4, the Preview indexer WebSocket then times out and the wallet never syncs. `scripts/lib.mjs` allows 5 s, as `lib/koios.mjs` does for Cardano.
- **Trust:** the issuer is the trusted link between the chains. The proof shows that *an* issued receipt is held, not which Cardano payment it came from.
