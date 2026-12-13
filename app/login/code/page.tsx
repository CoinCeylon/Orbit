import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/public-pages";

export const metadata = { title: "Two-factor verification" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthPage title="Verify your login" description="Enter the current code from your authenticator app."><AuthForm kind="otp" next={(await searchParams).next} /></AuthPage>;
}
