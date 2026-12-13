# Orbit source map

- app and components implement public pages, accounts, member dashboards, admin tools and share links.
- lib/auth.ts initializes Better Auth with email verification, password reset, sessions and TOTP. lib/mail.ts writes a private local inbox by default.
- db/schema.sql initializes app and auth tables on PostgreSQL or embedded PostgreSQL. app actions validate inputs and check permissions before changes.
- lib/circles.ts serializes updates to a circle and archives accepted rules and funder activity. lib/rules.ts calculates the reserve floor and payout status.
- lib/koios.mjs is the single Cardano Preprod chain-data module (Koios, no API key; Blockfrost is not used). Failed or empty lookups throw instead of returning empty data.
- lib/cardano-wallet.ts verifies Cardano CIP-30 data signatures on single-use messages tied to the registered payment credential.
- lib/receipts.ts issues time-limited demo share links that disclose only the status. Links can be revoked by the member who created them.
- contracts/cardano and contracts/midnight contain separately compiled testnet modules.
- public includes the original short explainer video and captions, editable by admin through a YouTube reference.

## Data and access

Session permissions are applied on the server. Circle owners invite members to slots. A member reads their own circles and receives aliases for other circle members. Terms acceptance is versioned. Admin requires a verified designated role and 2FA to read operations or publish content.

Payments simulated inside the web app are stored as practice records. If a waiting member fails to pay, deposits stay held; the round can remain paused. The preprod validator has the same reserve check. The attester must check Cardano eligibility before it adds a commitment to the Midnight contract. Public Cardano transaction addresses and amounts remain visible on that chain.

For public hosting, serve the app behind HTTPS with a dedicated database, a verified sender, a strong auth secret and a trusted proxy that replaces client-supplied forwarding headers.
