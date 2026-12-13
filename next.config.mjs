/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: [
    "@electric-sql/pglite", "pg", "@emurgo/cardano-serialization-lib-nodejs",
    "@emurgo/cardano-message-signing-nodejs", "@midnight-ntwrk/compact-runtime",
    "@midnight-ntwrk/midnight-js-indexer-public-data-provider", "@midnightntwrk/onchain-runtime-v4",
  ],
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default config;
