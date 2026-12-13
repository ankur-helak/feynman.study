"use client";

import { useEffect, useRef, useState } from "react";
import { confirmEmail } from "@/app/auth/actions";

type Link = { tokenHash: string; type: "invite" | "recovery" };

export default function PasswordConfirmation({ rejected }: { rejected: boolean }) {
  const [link, setLink] = useState<Link | null | undefined>();
  const [mismatch, setMismatch] = useState(false);
  const linkRead = useRef(false);
  useEffect(() => {
    if (linkRead.current) return;
    linkRead.current = true;
    const { hash, pathname, search } = window.location;
    const fields = new URLSearchParams(hash.slice(1));
    if (hash) window.history.replaceState(window.history.state, "", pathname + search);
    const tokenHash = fields.get("token_hash");
    const type = fields.get("type");
    setLink(tokenHash && (type === "invite" || type === "recovery") ? { tokenHash, type } : null);
  }, []);
  if (link === undefined) return <p role="status">Reading your link…</p>;
  if (!link || rejected) return <><h1>Request a new link</h1>
    <p>This link could not be used. Request a password reset or ask for another invitation.</p>
    <a className="text-button" href="/auth/forgot">Request a reset link</a></>;
  return <>
    <h1>{link.type === "invite" ? "Accept your invitation" : "Reset your password"}</h1>
    <p className="field-hint">Use at least 12 characters.</p>
    {mismatch && <p role="alert">Make sure both passwords match.</p>}
    <form className="account-form" action={confirmEmail} onSubmit={(event) => {
      const form = new FormData(event.currentTarget);
      if (form.get("password") !== form.get("confirmation")) {
        event.preventDefault();
        setMismatch(true);
      }
    }}>
      <input type="hidden" name="token_hash" value={link.tokenHash} /><input type="hidden" name="type" value={link.type} />
      <label htmlFor="password">New password</label><input id="password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required />
      <label htmlFor="confirmation">Confirm password</label><input id="confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={72} required />
      <button className="button primary">Save password</button>
    </form>
  </>;
}
