import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";
import Providers from "@/components/Providers";

export const metadata: Metadata = {
  title: { default: "StockPad", template: "%s · StockPad" },
  description: "Inventory, billing and accounts for refurbished electronics",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request, so it carries the nonce from proxy.ts's Content Security
  // Policy (pages built ahead of time would have scripts without it, and the browser would block them).
  await connection();
  return (
    <html lang="en-IN">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
