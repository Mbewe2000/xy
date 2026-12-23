import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  skipTrailingSlashRedirect: true,
  distDir: process.env.PLANNER_BUILD_DIR ?? ".next",
};

export default config;
