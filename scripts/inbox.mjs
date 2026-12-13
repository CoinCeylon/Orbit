import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const folder = join(resolve(process.env.ORBIT_DATA_DIR || ".orbit"), "mail");
const filter = process.argv[2]?.trim().toLowerCase();
const files = await readdir(folder).catch(error => {
  if (error.code === "ENOENT") return [];
  throw error;
});
const mails = await Promise.all(files.filter(file => /^[a-f0-9-]+\.json$/.test(file)).map(async file =>
  JSON.parse(await readFile(join(folder, file), "utf8")),
));
const newest = mails.filter(mail => !filter || mail.email.toLowerCase() === filter)
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
if (!newest.length) console.log("No local account emails yet. Sign up or request a reset in Orbit.");
for (const mail of newest) console.log(mail.kind + " · " + mail.email + "\n" + mail.url + "\n");
