import path from "node:path";
/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: { root: path.resolve("."), },
  images: { remotePatterns: [{ protocol: "https", hostname: "coin-images.coingecko.com" }] },
};
export default nextConfig;
