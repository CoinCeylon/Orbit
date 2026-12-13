import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/public-pages";

export const metadata = { title: "Sign up" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthPage title="Create an account" description="Use a display name and verify your email to get started."><AuthForm kind="signup" next={(await searchParams).next} /></AuthPage>;
}
