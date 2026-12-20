import type { NextConfig } from 'next'

// The screens for the on-phone app: plain files, no server (scripts/local/build.mjs).
const nextConfig: NextConfig = {
  output: 'export',
  basePath: '/nutrition-app',
  trailingSlash: true,
  experimental: { cpus: 2 },
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  images: { unoptimized: true },
}

export default nextConfig
