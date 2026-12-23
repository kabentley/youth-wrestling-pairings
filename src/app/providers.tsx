"use client";

import { SessionProvider, signOut, useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { clearActingAsHintCookieInBrowser, hasActingAsHintCookie } from "@/lib/actingAsHint";

function ActingAsBannerInner() {
  const { data: session, status, update } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (status !== "loading" && !session?.actingAs) {
      clearActingAsHintCookieInBrowser();
    }
  }, [status, session?.actingAs]);
  if (!session?.actingAs) return null;

  async function returnToAdmin() {
    setPending(true);
    setError(false);
    try {
      const restored = await update({ action: "stop-acting-as" });
      if (restored?.user?.role === "ADMIN" && !restored.actingAs) {
        clearActingAsHintCookieInBrowser();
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
        : (
          <button
            className="nav-btn"
            type="button"
            onClick={() => {
              clearActingAsHintCookieInBrowser();
              void signOut({ callbackUrl: "/auth/signin" });
            }}
          >
            Sign in again
          </button>
        )}
      {error && <span role="alert">Could not return to admin. Try again.</span>}
    </aside>
  );
}

function ActingAsBanner() {
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    setShowBanner(hasActingAsHintCookie(document.cookie));
  }, []);

  if (!showBanner) return null;

  return (
    <SessionProvider refetchOnWindowFocus={false} refetchInterval={0}>
      <ActingAsBannerInner />
    </SessionProvider>
  );
}

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <>
      <ActingAsBanner />
      {children}
    </>
  );
}
