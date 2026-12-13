import AccountShell from "@/components/account-shell";
import { signIn } from "@/app/auth/actions";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error === "expired" ? "Your session expired. Sign in to continue."
    : error === "signout" ? "Sign-out could not be completed. Open My Courses and try again."
    : error ? "Check your email and password and try again." : "";
  return <AccountShell><main className="form-card account-card">
    <h1>Sign in</h1><p className="field-hint">Use the email address from your Feynman.study invitation.</p>
    {message && <p role="alert">{message}</p>}
    <form className="account-form" action={signIn}>
      <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" maxLength={320} required />
      <label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" maxLength={256} required />
      <button className="button primary">Sign in</button>
    </form>
    <a className="text-button" href="/auth/forgot">Forgot password?</a>
  </main></AccountShell>;
}
