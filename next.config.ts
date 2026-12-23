import type { NextConfig } from "next";

const config: NextConfig = {
  // This folder can sit inside another repo, so say where the app starts.
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  agentRules: false,
};

export default config;
