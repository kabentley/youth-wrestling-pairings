import "./globals.css";
import type { Metadata } from "next";

import Providers from "./providers";

const isDev = process.env.NODE_ENV === "development" || process.env.VERCEL_ENV === "preview";

export const metadata: Metadata = {
  title: "ICWL Scheduler",
  description: "Youth wrestling meet scheduler and pairing tool",
  icons: {
    icon: isDev
      ? { url: "/icons/wrestling-dev.svg", type: "image/svg+xml" }
      : { url: "/icons/icwl.jpg", type: "image/jpeg" },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <div className="app-frame">{children}</div>
        </Providers>
      </body>
    </html>
  );
}
