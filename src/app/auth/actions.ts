"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { serverClient } from "@/lib/supabase/server";

const email = z.email().max(320);
const credentials = z.object({ email, password: z.string().min(1).max(256) });

export async function signIn(form: FormData) {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) redirect("/login?error=credentials");
  const db = await serverClient();
  const { data, error } = await db.auth.signInWithPassword(parsed.data);
  if (error || !data.user || data.user.is_anonymous) redirect("/login?error=credentials");
  redirect("/dashboard");
}

export async function signOut() {
  const db = await serverClient();
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error && error.name !== "AuthSessionMissingError") redirect("/login?error=signout");
  redirect("/login");
}

export async function requestReset(form: FormData) {
  const address = email.safeParse(form.get("email"));
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) redirect("/auth/forgot?error=unavailable");
  if (address.success) {
    const db = await serverClient();
    await db.auth.resetPasswordForEmail(address.data, { redirectTo: new URL("/auth/confirm", appUrl).toString() });
  }
  redirect("/auth/forgot?sent=1");
}

export async function confirmEmail(form: FormData) {
  const parsed = z.object({
    token_hash: z.string().min(1).max(512),
    type: z.enum(["invite", "recovery"]),
    password: z.string().min(12).max(72).refine((value) => new TextEncoder().encode(value).byteLength <= 72),
  }).safeParse({ token_hash: form.get("token_hash"), type: form.get("type"), password: form.get("password") });
  if (!parsed.success || parsed.data.password !== form.get("confirmation")) redirect("/auth/confirm?error=password");
  const { password, ...token } = parsed.data;
  const db = await serverClient();
  const { error } = await db.auth.verifyOtp(token);
  if (error) redirect("/auth/confirm?error=link");
  const { error: passwordError } = await db.auth.updateUser({ password });
  if (passwordError) {
    await db.auth.signOut({ scope: "local" });
    redirect("/auth/confirm?error=password");
  }
  redirect("/dashboard");
}
