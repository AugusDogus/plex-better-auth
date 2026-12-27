import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise `next dev` writes an AGENTS.md into this folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
