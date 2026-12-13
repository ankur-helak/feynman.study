import AccountShell from "@/components/account-shell";
import { requestReset } from "../actions";

export default async function Forgot({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return <AccountShell><main className="form-card account-card">
    <h1>Reset your password</h1>
    {sent ? <p role="status">If this email belongs to an invited account, you’ll receive a reset link.</p> : <>
      {error && <p role="alert">{error === "link" ? "This link is invalid or has expired. Request a new reset link or ask for another invitation." : "Password reset is temporarily unavailable."}</p>}
      <form className="account-form" action={requestReset}>
        <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" maxLength={320} required />
        <button className="button primary">Send reset link</button>
      </form>
    </>}
    <a className="text-button" href="/login">Back to sign in</a>
  </main></AccountShell>;
}
