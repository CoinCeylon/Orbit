import { authentication } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handler(request: Request) {
  return (await authentication()).handler(request);
}

export { handler as GET, handler as POST };
