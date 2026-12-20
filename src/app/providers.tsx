"use client";

import { SessionProvider, signOut, useSession } from "next-auth/react";
import { useState } from "react";
import type { ReactNode } from "react";

function ActingAsBanner() {
  const { data: session, update } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  if (!session?.actingAs) return null;

  async function returnToAdmin() {
    setPending(true);
    setError(false);
    try {
      const restored = await update({ action: "stop-acting-as" });
      if (restored?.user?.role === "ADMIN" && !restored.actingAs) {
        window.location.replace("/admin?tab=users");
        return;
      }
    } catch {
      // Keep the return control available for a retry.
    }
    setError(true);
    setPending(false);
  }

  return (
    <aside className="acting-as-banner" aria-label="User switch">
      <span>{session.actingAs.expired ? "This user session has ended." : `Using the app as ${session.user?.username}`}</span>
      {session.actingAs.canReturn
        ? <button className="nav-btn" type="button" onClick={() => void returnToAdmin()} disabled={pending}>Return to admin</button>
        : <button className="nav-btn" type="button" onClick={() => void signOut({ callbackUrl: "/auth/signin" })}>Sign in again</button>}
      {error && <span role="alert">Could not return to admin. Try again.</span>}
    </aside>
  );
}

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <SessionProvider
      refetchOnWindowFocus={false}
      refetchInterval={0}
    >
      <ActingAsBanner />
      {children}
    </SessionProvider>
  );
}
