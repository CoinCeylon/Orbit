import { z } from "zod";
import { account } from "@/lib/auth";
import { appOrigin } from "@/lib/config";
import { OrbitError } from "@/lib/circles";
import { cardanoChallenge, linkCardano } from "@/lib/cardano-wallet";

const hex = z.string().regex(/^(?:[a-f0-9]{2})+$/).max(2500);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("challenge"), address: hex }),
  z.object({ action: z.literal("link"), id: z.string().uuid(), signature: hex, key: hex }),
]);

export async function POST(request: Request) {
  if (request.headers.get("origin") !== appOrigin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const user = await account();
  if (!user) return Response.json({ error: "Log in to link a wallet." }, { status: 401 });
  if (Number(request.headers.get("content-length")) > 7000) return Response.json({ error: "Request too large." }, { status: 413 });
  try {
    const raw = await request.text();
    if (raw.length > 7000) return Response.json({ error: "Request too large." }, { status: 413 });
    const command = requestSchema.parse(JSON.parse(raw));
    if (command.action === "challenge") return Response.json(await cardanoChallenge(user.id, command.address));
    return Response.json({ address: await linkCardano(user.id, command.id, command.signature, command.key) });
  } catch (error) {
    return Response.json({ error: error instanceof OrbitError ? error.message : "Orbit could not link that wallet." }, { status: 400 });
  }
}
