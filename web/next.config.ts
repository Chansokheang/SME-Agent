import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  // Opened through the remote links (compose.remote.yml) while running `npm run dev`: let the dev
  // server's own files load there too.
  allowedDevOrigins: ["*.trycloudflare.com"],
};

export default nextConfig;
