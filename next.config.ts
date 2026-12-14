import type { NextConfig } from "next";

// Security headers for every response. The Content Security Policy for pages is set per request
// in proxy.ts (it needs a fresh nonce); the invoice sets its own.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Business data must not stay in the browser cache of a shared computer.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      // Barcode images never change for a SKU, so the label printer can reuse them.
      { source: "/api/barcode/:path*", headers: [{ key: "Cache-Control", value: "private, max-age=86400" }] },
    ];
  },
};

export default nextConfig;
