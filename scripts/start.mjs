import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const origin = new URL(process.env.ORBIT_URL || "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost"].includes(origin.hostname) || origin.protocol !== "http:") {
  throw new Error("npm start serves the local project. Use your deployment's HTTPS setup for an external origin.");
}
const args = process.argv.slice(2);
const mode = args.includes("--dev") || !existsSync(".next/BUILD_ID") ? "dev" : "start";
const portFlag = args.indexOf("--port");
const requestedPort = portFlag < 0 ? origin.port || "3000" : args[portFlag + 1];
if (!/^[0-9]{1,5}$/.test(requestedPort) || Number(requestedPort) > 65535 || Number(requestedPort) < 1) {
  throw new Error("A valid local port is required.");
}
const require = createRequire(import.meta.url);
const cli = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [cli, mode, "--hostname", "127.0.0.1", "--port", requestedPort], {
  stdio: "inherit",
  env: {
    ...process.env,
    ORBIT_URL: process.env.ORBIT_URL || "http://127.0.0.1:" + requestedPort,
    NEXT_TELEMETRY_DISABLED: "1",
  },
});
child.on("exit", code => { process.exitCode = code ?? 0; });
