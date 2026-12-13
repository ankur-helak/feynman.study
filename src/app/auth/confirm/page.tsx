import type { Metadata } from "next";
import AccountShell from "@/components/account-shell";
import PasswordConfirmation from "@/components/password-confirmation";

export const metadata: Metadata = { referrer: "no-referrer" };

export default async function Confirm({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <AccountShell><main className="form-card account-card">
    <PasswordConfirmation rejected={!!error} />
  </main></AccountShell>;
}
