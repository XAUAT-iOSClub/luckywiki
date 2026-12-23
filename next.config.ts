import type { NextConfig } from "next";

const isDevelopment = process.env.NODE_ENV === "development";

/**
 * Pages are prerendered, so a per-request nonce is not possible and Next.js
 * needs inline scripts. Article content is therefore made safe by
 * `lib/html-sanitize.ts`; this policy limits what is left: which hosts may
 * serve scripts, plugins, `<base>` hijacking, form targets and framing.
 */
const contentSecurityPolicy = [
  [
    "script-src 'self' 'unsafe-inline'",
    // Monaco is loaded from jsDelivr; the HTML preview frame inherits this
    // policy and needs the Tailwind CDN.
    "https://cdn.jsdelivr.net https://cdn.tailwindcss.com",
    process.env.VERCEL_ENV === "preview" ? "https://vercel.live" : "",
    // React and webpack use eval for debugging in development only.
    isDevelopment ? "'unsafe-eval'" : "",
  ]
    .filter(Boolean)
    .join(" "),
  "worker-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  experimental: {
    turbopackFileSystemCacheForBuild: true,
  },
  transpilePackages: ["@luckyfishes/markdown-core"],
  images: {
    formats: ["image/avif", "image/webp"],
  },
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-XSS-Protection", value: "1; mode=block" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
  redirects: async () => [
    {
      source: "/:lang/:path+/",
      destination: "/:lang/:path+",
      permanent: true,
    },
  ],
};

export default nextConfig;
