# Orbit testnet handoff

Use Cardano **Preprod** and Midnight **Preview**. The website's practice ledger runs independently of testnet transactions.

## Cardano escrow

A real deployment and full 10-round circle on Preprod, driven by the scripts in `onchain/`, is recorded in [testnet-evidence.md](testnet-evidence.md).

The compiled blueprint is contracts/cardano/plutus.json. To regenerate it with Aiken v1.1.24, run aiken check and aiken build inside contracts/cardano.

Use the destination's Cardano Preprod tooling to apply a consumed seed output reference as the validator parameter. The resulting script hash is the deployed policy ID. Mint one ORBIT marker and lock it with an inline State datum at the same validator address. Start with ten distinct payment key hashes, all ten signers, the accepted agreement fingerprint, the funder and the agreed timing windows. The token sits in the one continuing state output. The opening datum carries the funder's refundable minimum-UTxO bond and any separately locked reserve.

Build funding, deposit and settlement transactions from the latest marker UTxO. Include the relevant payment-key witness. The finite validity range may span at most five minutes. Use the upper validity bound for a new round's opening time. To mark an on-time deposit, put the entire validity range at or before the due time. Start a late deposit strictly after the due time. Split a signing attempt that would straddle the deadline into a new validity window. Submit settlement after grace. The final transaction burns the marker and releases unused reserve and the bond to their funder.

Set ORBIT_CARDANO_POLICY to the **parameterized deployed policy**. No API key is needed: the checker reads Cardano Preprod through the public **Koios** API (lib/koios.mjs). Blockfrost is not used because it is shutting down (its Preprod service ends 30 Dec 2026). After six confirmations the issuer can check a settlement.

    node scripts/preprod-check.mjs SETTLEMENT_TX MEMBER_PAYMENT_ADDRESS SLOT_1_TO_10

Look up the member address from the authenticated account's signature-verified wallet link. The checker pins the Koios Preprod provider, verifies the marker transition and checks the exact payment credential and on-time flag in the spent datum. A later slot, reserve draw or late contribution does not produce an eligible result.

The Koios module never turns a failure into an empty answer. An unknown transaction hash, an HTTP error or an unreachable network all stop the checker with a clear message (exit code 1). If Koios sends an inline datum only as JSON, the module fetches its exact bytes by datum hash and checks that they hash to the on-chain value. On networks with a slow or broken IPv6 route, Node's default 250 ms connection attempt is too short, so the module allows 5 s per attempt. Set ORBIT_KOIOS_URL to use another Koios-compatible endpoint.

## Midnight receipts

Use Compact toolchain 0.36.1 with Compact runtime 0.21.0 and the Ledger 9-compatible Preview SDK and prover. The supplied generated directory contains the matching contract module, ZKIR and proving and verification keys. Regenerate with **compact compile +0.36.1 orbit_receipt.compact generated** from the contracts/midnight directory when changing the contract. Compile inside a suitable Linux environment or container if using Windows. The generated files can be used from Windows with Node.js.

The testnet deployment uses a private 32-byte issuer key with its commitment as the constructor argument. Issue at most one holder commitment per eligible payment in the attester's issuance records. The issuer first checks the confirmed Cardano state transition for the authenticated member. Register that member's commitment with registerReceipt, using the issuerKey local witness and the issuer's testnet wallet. The published commitment contains no member name, email or Cardano transaction ID.

A member generates a fresh random 32-byte holder key locally per receipt. Store it in the holder's encrypted private state. The verifier supplies a fresh random 32-byte request. Call proveOnTime with the request using the holderKey and holderPath witnesses in witnesses.mjs. The Compact ledger exposes whether that request is in verified. The verifier checks the result on the pinned contract address, and must bind the request to their verification session and expire it after use.

The proofs use an issuer-authorized commitment on Midnight. The issuer's confirmed Cardano check remains the trust boundary between networks. A demo share link uses the local practice ledger.

**Deployed:** the contract runs on Midnight Preview at `dad3a0f820eff0ecbde09b8de1ca250785059985d2cb2ca90dce9b7081ea1b19`, deployed and exercised (registerReceipt, proveOnTime) by the headless scripts in `contracts/midnight/scripts` (no browser wallet). See contracts/midnight/README.md and testnet-evidence.md.

The SDK adapter in contracts/midnight/sdk.mjs supplies the compiled contract, witnesses and deployment and join calls. Instantiate it with your Preview wallet, proof, public data and private-state providers. Configure ORBIT_MIDNIGHT_PREVIEW_CONTRACT after deployment. The website's live verifier reads the deployed state through the Preview indexer and checks both verifier key hashes against the packaged Compact build before accepting a request result.

## Submission

Push reviewed source to your assigned official UniHack repository. Include the setup information and project license. Record a separate two-to-four-minute judging video with the app and your verified testnet deployment. The site's short explainer is the member onboarding clip.
