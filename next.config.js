/** @type {import('next').NextConfig} */
const nextConfig = {
  // Safe, low-risk HTTP hardening for every page and API response.
  // A strict CSP is intentionally deferred until third-party and PWA flows are tested.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-DNS-Prefetch-Control', value: 'off' },
      ],
    }]
  },
  async redirects() {
    return [
      {
        source: '/projects/tasks',
        destination: '/projects/teams?tab=tasks',
        permanent: false,
      },
      {
        source: '/projects/teams',
        has: [{ type: 'query', key: 'tab', value: 'active' }],
        destination: '/projects/teams?tab=teams',
        permanent: false,
      },
      {
        source: '/projects/teams',
        has: [{ type: 'query', key: 'tab', value: 'formation' }],
        destination: '/projects/teams?tab=teams',
        permanent: false,
      },
      {
        source: '/projects/teams',
        has: [{ type: 'query', key: 'tab', value: 'projects' }],
        destination: '/projects/teams?tab=tasks',
        permanent: false,
      },
    ]
  },
}

module.exports = nextConfig
