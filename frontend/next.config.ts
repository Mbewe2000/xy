import type { NextConfig } from "next";

const config: NextConfig = {
  allowedDevOrigins: process.env.PLANNER_DEV_HOST ? [process.env.PLANNER_DEV_HOST] : undefined,
  poweredByHeader: false,
  devIndicators: false,
  skipTrailingSlashRedirect: true,
  distDir: process.env.PLANNER_BUILD_DIR ?? ".next",
};

export default config;
