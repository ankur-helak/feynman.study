import { Path } from "@phosphor-icons/react/dist/ssr";
import { signOut } from "@/app/auth/actions";
import type { ReactNode } from "react";

export default function AccountShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  return <div className="app-shell">
    <header className="site-header account-header">
      <a className="brand" href="/" aria-label="Feynman.study home"><span className="brand-mark"><Path size={24} weight="bold" /></span>Feynman<span className="brand-dot">.study</span></a>
      {signedIn && <form action={signOut}><button className="text-button">Sign out</button></form>}
    </header>
    {children}
  </div>;
}
