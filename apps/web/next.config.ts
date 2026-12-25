import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // IMPORTANT (PRD Section 8.2): Never force skipWaiting automatically!
  // Clients show a non-intrusive "Update ready — reload" banner only on the Today tab when no workout is active.
  register: false,
});

const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
};

export default withSerwist(nextConfig);
