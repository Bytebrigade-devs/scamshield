import AccountSupportClient from "./AccountSupportClient";
import { m5BackendMode } from "@/lib/m5-mode";

export default function AccountSupportPage() {
  if (!m5BackendMode) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-text">
        <h1 className="text-2xl font-bold text-text">Support</h1>
        <section
          role="status"
          className="space-y-2 rounded-lg border border-border-subtle bg-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-semibold text-text">Customer support is currently unavailable</h2>
          <p className="text-sm text-text-muted">
            In-app support requests are not enabled in this release. No request data is collected or stored here.
          </p>
        </section>
      </main>
    );
  }

  return <AccountSupportClient />;
}
