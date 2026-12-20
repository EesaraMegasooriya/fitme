import type { NextConfig } from 'next';

/**
 * The browser only ever talks to this Next.js origin. `/api/*` is proxied
 * server-side to the FitMe API, so session cookies stay first-party and no
 * backend secret or address is shipped to the client.
 */
const BACKEND_URL = process.env.BACKEND_URL ?? 'http://127.0.0.1:4400';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Garment photos up to 15 MB are uploaded through the /api rewrite.
    proxyClientMaxBodySize: '20mb',
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      ],
    }];
  },
};

export default nextConfig;
