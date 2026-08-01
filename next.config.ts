import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next.js 16 blocks cross-origin requests to dev-only resources (HMR
  // websocket, dev font proxy) from non-localhost origins. The public
  // preview tunnel serves the app from <hash>.<env>.vorflux.com, so allow
  // any vorflux.com subdomain ("**" matches at any depth) plus localhost.
  allowedDevOrigins: ["localhost", "127.0.0.1", "**.vorflux.com"],
};

export default nextConfig;
