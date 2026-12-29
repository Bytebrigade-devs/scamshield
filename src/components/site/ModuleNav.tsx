"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { m5BackendMode } from "@/lib/m5-mode";
import styles from "./ModuleNav.module.css";

type SessionState = "signedOut" | "signedIn" | "staff";
type Variant = "bar" | "embedded" | "sidebar";

function readSessionState(): SessionState {
  if (typeof document === "undefined") return "signedOut";
  const raw = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("scamshield_access_token="));
  if (!raw) return "signedOut";
  const token = raw.slice("scamshield_access_token=".length);
  const payloadPart = token.split(".")[1];
  if (!payloadPart) return "signedOut";
  try {
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as {
      exp?: unknown;
      app_metadata?: { role?: unknown };
    };
    if (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now()) return "signedOut";
    const role = typeof payload.app_metadata?.role === "string"
      ? payload.app_metadata.role.trim().toLowerCase()
      : "";
    if (role === "admin" || role === "support") return "staff";
    return "signedIn";
  } catch {
    return "signedOut";
  }
}

const subscribe = () => () => {};
const getServerSnapshot = (): SessionState => "signedOut";

function isActive(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/" || ["/onboarding", "/benefits", "/privacy", "/share", "/signup-preview"]
      .some((route) => pathname === route || pathname.startsWith(`${route}/`));
  }
  if (href === "/pricing") {
    return pathname === "/pricing" || pathname.startsWith("/pricing/") || pathname.startsWith("/checkout");
  }
  if (href === "/account/subscription") {
    return pathname === "/account/subscription" || pathname.startsWith("/account/subscription/");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function ModuleNav({ variant = "bar" }: { variant?: Variant }) {
  const pathname = usePathname() ?? "/";
  const session = useSyncExternalStore(subscribe, readSessionState, getServerSnapshot);

  const links = [
    { href: "/", label: "Home" },
    { href: "/checker", label: "Scam checker" },
    { href: "/vault", label: "Password vault" },
    { href: "/safety-score", label: "Safety score" },
    { href: "/pricing", label: "Plans" },
    ...(m5BackendMode ? [{ href: "/account/support", label: "Support" }] : []),
    session === "signedOut"
      ? { href: "/login", label: "Sign in" }
      : { href: "/account/subscription", label: "Account" },
    ...(session === "staff" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  if (variant === "sidebar") {
    return (
      <nav aria-label="ScamShield modules" className={styles.sidebarNav}>
        <p className={styles.sidebarCaption}>ScamShield modules</p>
        <div className={styles.sidebarLinks}>
          {links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`${styles.sidebarLink} ${isActive(pathname, item.href) ? styles.sidebarActive : ""}`}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    );
  }

  const items = links.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      className={`${styles.link} ${isActive(pathname, item.href) ? styles.active : ""}`}
      aria-current={isActive(pathname, item.href) ? "page" : undefined}
    >
      {item.label}
    </Link>
  ));

  if (variant === "embedded") {
    return <nav aria-label="ScamShield modules" className={styles.embedded}>{items}</nav>;
  }

  return (
    <nav aria-label="ScamShield modules" className={styles.bar}>
      <div className={styles.barInner}>{items}</div>
    </nav>
  );
}

export function SiteHeader() {
  return (
    <header className={styles.siteHeader}>
      <div className={styles.siteHeaderInner}>
        <Link href="/" className={styles.brand} aria-label="ScamShield home">
          ScamShield
        </Link>
        <ModuleNav variant="embedded" />
      </div>
    </header>
  );
}
