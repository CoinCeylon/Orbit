import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/public-pages";

export const metadata = { title: "Log in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; verified?: string }> }) {
  const p = await searchParams;
  return <AuthPage title="Log in" description="Open your circles and payment receipts."><AuthForm kind="login" next={p.next} verified={p.verified === "1"} /></AuthPage>;
}
