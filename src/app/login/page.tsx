import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Log in — FinderApp" };

export default function LoginPage() {
  return <LoginForm />;
}
