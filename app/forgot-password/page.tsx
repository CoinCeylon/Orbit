import { AuthForm } from "@/components/auth-form";
import { AuthPage } from "@/components/public-pages";

export const metadata = { title: "Reset password" };
export default function Page() {
  return <AuthPage title="Reset your password" description="Enter the email you use for Orbit."><AuthForm kind="forgot" /></AuthPage>;
}
