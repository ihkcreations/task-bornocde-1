import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser, homeForRole } from "@/server/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const user = await getSessionUser();
  if (user) redirect(homeForRole(user.role));
  const sp = await searchParams;
  const initialEmail = typeof sp.email === "string" ? sp.email : "";
  return <LoginForm initialEmail={initialEmail} />;
}
