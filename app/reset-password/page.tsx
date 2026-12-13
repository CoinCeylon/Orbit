import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/public-pages";

export const metadata = { title: "Choose password" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <AuthPage title="Choose a new password" description="Saving a new password ends existing sessions."><AuthForm kind="reset" token={(await searchParams).token} /></AuthPage>;
}
