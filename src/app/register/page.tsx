import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser, homeForRole } from "@/server/auth";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Patient sign-up" };

export default async function RegisterPage() {
  const user = await getSessionUser();
  if (user) redirect(homeForRole(user.role));
  return <RegisterForm />;
}
