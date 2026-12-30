"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { ShieldCheck, LayoutGrid, LockKeyhole, KeyRound, Activity, Folder, Clock3, NotebookText, Menu, X, ChevronRight } from "lucide-react";
import { ModuleNav } from "@/components/site/ModuleNav";
import { useVault } from "./provider";
import { Button } from "./ui";

const sections = [
  { href: "/vault", label: "All items", Icon: LayoutGrid },
  { href: "/vault/notes", label: "Secure notes", Icon: NotebookText },
  { href: "/vault/generator", label: "Generator", Icon: KeyRound },
  { href: "/vault/health", label: "Password health", Icon: Activity },
  { href: "/vault/folders", label: "Folders", Icon: Folder },
  { href: "/vault/activity", label: "Activity history", Icon: Clock3 },
];
export function VaultShell({ children }: { children: ReactNode }) {
  const pathname = usePathname(); const [menu, setMenu] = useState(false); const vault = useVault();
  const locked = vault.locked || pathname === "/vault/locked";
  return <div className="vault-app">
    {menu && <button aria-label="Close navigation" className="sidebar-backdrop" onClick={() => setMenu(false)} />}
    <aside className={`vault-sidebar ${menu ? "is-open" : ""}`}>
      <Link href="/vault" className="brand" onClick={() => setMenu(false)}><ShieldCheck size={27} strokeWidth={1.7} /><span>ScamShield</span></Link>
      <button className="mobile-menu-close icon-button" aria-label="Close menu" onClick={() => setMenu(false)}><X size={21} /></button>
      <p className="nav-caption">Your safety space</p>
      <nav aria-label="Application navigation" className="primary-nav">
        <Link href="/" onClick={() => setMenu(false)}><LayoutGrid size={19} />Overview</Link>
        <Link href="/vault" className="module-selected" onClick={() => setMenu(false)}><LockKeyhole size={19} />Password vault</Link>
        <Link href="/checker" onClick={() => setMenu(false)}><ShieldCheck size={19} />Scam checker</Link>
      </nav>
      <ModuleNav variant="sidebar" />
      <div className="nav-divider" /><p className="nav-caption">Password vault</p>
      <nav aria-label="Vault navigation" className="section-nav">{sections.map(({ href, label, Icon }) => {
        const active = href === "/vault" ? pathname === href || pathname?.startsWith("/vault/login") || pathname === "/vault/new" : pathname?.startsWith(href);
        return <Link key={href} href={locked ? "/vault/locked" : href} aria-current={active ? "page" : undefined} onClick={() => setMenu(false)}><Icon size={19} strokeWidth={1.7} />{label}</Link>;
      })}</nav>
      <div className="sidebar-bottom"><Button variant="secondary" onClick={() => { setMenu(false); vault.lock(); }} disabled={locked}><LockKeyhole size={16} />{locked ? "Vault locked" : "Lock vault"}</Button><p>Auto-lock after 5 min of inactivity</p></div>
    </aside>
      <div className="vault-workspace">
      <header className="vault-topbar"><div className="desktop-breadcrumb">ScamShield <ChevronRight size={14} /> Module 3</div><div className="mobile-brand"><button className="icon-button" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu size={21} /></button><ShieldCheck size={22} /><strong>ScamShield</strong></div><div className="vault-session"><ShieldCheck size={17} /><span>{locked ? "Vault locked" : "Encrypted vault unlocked"}</span><button className="icon-button mobile-lock" aria-label="Lock vault" onClick={vault.lock} disabled={locked}><LockKeyhole size={18} /></button></div></header>
      <div className="vault-notice">Private vault <span>· Items are encrypted before they are saved.</span></div>
      <main id="main" className="vault-main">{locked ? <VaultAccessScreen /> : children}</main>
      <footer className="vault-footer"><span>ScamShield / Password vault</span><Link href="/vault/states">Preview interface states</Link></footer>
    </div>
    <nav className="mobile-bottom-nav" aria-label="Quick navigation">{[sections[0], sections[2], sections[3]].map(({ href, label, Icon }) => <Link key={href} href={locked ? "/vault/locked" : href} aria-current={pathname === href ? "page" : undefined}><Icon size={20} /><span>{label === "All items" ? "Vault" : label === "Password health" ? "Health" : label}</span></Link>)}</nav>
    {vault.toast && <div role="status" className="vault-toast">{vault.toast}<button className="icon-button" aria-label="Dismiss notification" onClick={() => vault.notify("")}><X size={16} /></button></div>}
  </div>;
}
export function VaultAccessScreen() {
  const vault = useVault();
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setup = vault.backendStatus === "setup";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (setup && passphrase !== confirm) { setError("The passphrases do not match."); return; }
    setBusy(true);
    try { if (setup) await vault.setupVault(passphrase); else await vault.unlock(passphrase); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The vault could not be opened."); }
    finally { setPassphrase(""); setConfirm(""); setBusy(false); }
  }
  const heading = vault.backendStatus === "checking" ? "Checking your account" : vault.backendStatus === "signed-out" ? "Sign in to ScamShield" : vault.backendStatus === "unavailable" ? "Vault service unavailable" : setup ? "Set up your vault" : "Unlock your vault";
  return <><div className="page-heading"><div><h1>{heading}</h1><p className="muted mt-2">{vault.backendStatus === "checking" ? "Verifying sign-in and checking encrypted storage." : setup ? "Create a separate passphrase to encrypt your vault items." : "Your vault contents remain hidden until you unlock them."}</p></div></div><section className="locked-panel v-card"><LockKeyhole size={32} className="text-primary" />
    {vault.backendStatus === "checking" && <p role="status">Checking secure vault access…</p>}
    {vault.backendStatus === "signed-out" && <><p className="muted">Sign in with your ScamShield account to open your private vault.</p><a className="v-button" href="/login">Go to sign in</a></>}
    {vault.backendStatus === "unavailable" && <><p className="muted">The secure vault database is not ready or could not be reached. Your information has not been saved.</p>{vault.backendError && <p role="alert" className="field-error">{vault.backendError}</p>}</>}
    {(setup || vault.backendStatus === "locked") && <form className="form-stack" onSubmit={submit}>
      <h2>{setup ? "Create a vault passphrase" : "Enter your vault passphrase"}</h2>
      <label className="v-field">Vault passphrase<input className="v-input" type="password" autoComplete={setup ? "new-password" : "current-password"} minLength={12} maxLength={1024} required value={passphrase} onChange={event => setPassphrase(event.target.value)} /></label>
      {setup && <><label className="v-field">Confirm passphrase<input className="v-input" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirm} onChange={event => setConfirm(event.target.value)} /></label><p className="text-xs muted">This is separate from your ScamShield sign-in. If you forget it, the server cannot recover your encrypted vault.</p></>}
      {(error || vault.backendError) && <p role="alert" className="field-error">{error || vault.backendError}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Please wait…" : setup ? "Create encrypted vault" : "Unlock vault"}</Button>
    </form>}
    {vault.backendStatus === "unlocked" && <p role="status">Your vault is unlocked. It will lock after five minutes of inactivity.</p>}
  </section></>;
}
