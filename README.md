# Orbit

Orbit is a UniHack 2026 sittu project. Ten members contribute each round and receive the pot in a fixed order. The project includes the website, persistent practice circles, and compiled testnet contract files.

## Start on Windows

Use Node.js 22.16 or later. Extract the ZIP. Open the **Orbit** folder containing package.json, type **cmd** in File Explorer's address bar, and press Enter.

    npm ci
    npm start

Open http://127.0.0.1:3000. Keep the command window open. The first command installs the versions pinned in package-lock.json. The site starts with an embedded PostgreSQL database for local development. Its account data persists in .orbit between runs.

## Try the member flow

1. Select **Sign up**. Use a fictional test address such as member@example.test.
2. In a second Command Prompt in the same folder, run **npm run inbox**. Open the latest verification URL and log in. This local inbox also receives password-reset links.
3. Accept the demo terms on **Dashboard**. Open a practice scenario or create a draft circle with ten payout slots.
4. In **A round is waiting**, simulate Member 09's contribution and settle round nine. In **The reserve covers a miss**, settle and check the remaining 45 tADA reserve. In **The reserve needs a top-up**, add 5 tADA before settlement.
5. In **Receipts**, share a link for a settled on-time payment, verify it in a separate tab, and revoke it when finished.

On **Wallets**, pick any CIP-30 Cardano wallet the browser offers (Orbit is tested with **Eternl**) and link your Cardano payment credential with a signed one-time message. Set the wallet to Cardano Preprod: CIP-30 reports one common network ID for all testnets, so Preprod is checked in the wallet itself. Connecting a Midnight wallet is **optional**: the live verifier at `/verify/midnight` reads the deployed receipt contract on the server, without any wallet.

## Admin setup

1. Copy .env.example to .env.local before creating the admin account.
2. Set ORBIT_ADMIN_EMAIL to the email you will sign up with, such as organizer@example.test. Restart Orbit when editing env settings.
3. Sign up and verify that address. Open **Account** and enable two-factor authentication using a time-based authenticator. Keep the recovery codes locally.
4. Open **Admin panel** to review circles, users and disputes. Publish demo terms or change the explainer video. A blank video link uses the included walkthrough.

If your local test address has already been verified as a member, use a fresh test address for the bootstrap admin. Admin access requires both the assigned role and completed 2FA.

## Contract files

| Location | Contents |
|---|---|
| contracts/cardano/ | Cardano escrow and state-token policy in Aiken, unit tests and compiled Plutus blueprint. |
| contracts/midnight/ | Compact source, private witness functions, compiled JavaScript and proving and verification keys. |
| scripts/preprod-check.mjs | Read-only checker for an eligible on-time contribution in an Orbit escrow settlement on Cardano Preprod. |
| lib/koios.mjs | The one module that reads Cardano Preprod chain data, through the public Koios API (no API key). |
| onchain/ | Headless Node scripts (Mesh SDK + Koios, no browser wallet) that deploy the Cardano contract on Preprod and run a full 10-round circle. See onchain/README.md. |
| contracts/midnight/scripts/ | Headless Node scripts (Wallet SDK 2.x, local proof server, no browser wallet) that deployed the receipt contract on Midnight Preview, registered a receipt for an eligible Cardano payment and proved it. See contracts/midnight/README.md. |
| docs/testnet-evidence.md | Every transaction of the real Preprod circle, with explorer links, and the eligibility checker's results on its settlements. |
| docs/testnet.md | Deployment inputs and how Cardano eligibility becomes a Midnight claim. |

The practice website uses simulated deposits, payouts and receipt links. Wallet linking and network connection use the browser extension. The included contracts compile locally, but the package has no deployed contract addresses or live ceremony configured.

## Checks

    npm test
    npm run typecheck
    npm run build

The tests cover auth and 2FA, invite and consent rules, payout pauses and reserve draws, idempotent contribution writes, member access, wallet signatures and the compiled Midnight circuit's issuer, holder and replay checks.

## Configuration

Set DATABASE_URL to use a separate PostgreSQL server. Start the optional local database with **docker compose --profile postgres up -d postgres**. For a local Midnight proof server use **docker compose --profile midnight up proof-server**. The supplied proof server binds to loopback on port 6300.

Local email links are written under .orbit/mail. For HTTPS hosting, configure your own sending domain, database, URL and auth secret. Git ignores .env.local and runtime data. Keep wallet keys, issuer keys and the local inbox private.

Apache 2.0. See LICENSE.
