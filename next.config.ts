import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "**.cdninstagram.com" }, { protocol: "https", hostname: "**.fbcdn.net" }] },
  experimental: {
    serverActions: {
      bodySizeLimit: "15mb",
    },
  },
  // build autocontido para Docker/VPS (.next/standalone)
  output: "standalone",
};

export default nextConfig;
