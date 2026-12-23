import { NextResponse } from "next/server";
import { withAuth } from "next-auth/middleware";

import { ACTING_AS_HINT_COOKIE } from "./src/lib/actingAsHint";

export default withAuth(function middleware(req) {
  const pathname = req.nextUrl.pathname;
  const token = req.nextauth.token;
  if (token?.mustResetPassword) {
    const allowed =
      pathname.startsWith("/auth/force-reset") ||
      pathname.startsWith("/api/auth/force-reset") ||
      pathname.startsWith("/api/auth");
    if (!allowed) {
      const tokenInfo = token as { username?: unknown; user?: { username?: unknown } } | null | undefined;
      const username =
        tokenInfo && typeof tokenInfo.username === "string"
          ? tokenInfo.username
          : tokenInfo && typeof tokenInfo.user?.username === "string"
            ? tokenInfo.user.username
            : "";
      const url = req.nextUrl.clone();
      url.pathname = "/auth/force-reset";
      url.search = username ? `?username=${encodeURIComponent(username)}` : "";
      return NextResponse.redirect(url);
    }
  }
  const hasActingAs = Boolean((token as { actingAs?: unknown } | null | undefined)?.actingAs);
  const hasHintCookie = req.cookies.get(ACTING_AS_HINT_COOKIE)?.value === "1";
  if (hasActingAs && !hasHintCookie) {
    const res = NextResponse.next();
    res.cookies.set(ACTING_AS_HINT_COOKIE, "1", {
      path: "/",
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      httpOnly: false,
    });
    return res;
  }
  if (!hasActingAs && hasHintCookie) {
    const res = NextResponse.next();
    res.cookies.set(ACTING_AS_HINT_COOKIE, "", {
      path: "/",
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      httpOnly: false,
      maxAge: 0,
    });
    return res;
  }
}, {
  pages: {
    signIn: "/auth/signin",
  },
  callbacks: {
    authorized: ({ token, req }) => {
      const pathname = req.nextUrl.pathname;

      // Public routes
      if (pathname === "/" || pathname.startsWith("/auth")) return true;
      if (pathname.startsWith("/api/auth")) return true;
      if (pathname.startsWith("/api/public")) return true;
      if (pathname.startsWith("/api/league")) return true;
      if (pathname.startsWith("/icons/")) return true;

      // Everything else requires login
      return !!token;
    },
  },
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/).*)"],
};
