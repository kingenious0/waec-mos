/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production'

const securityHeaders = [
  // Prevent clickjacking
  { key: 'X-Frame-Options', value: 'DENY' },
  // Stop MIME-type sniffing
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Content Security Policy — self only, inline styles allowed (Next runtime needs them)
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // Vercel Live feedback toolbar (injected on deployments) is allowed; everything else is self.
      "script-src 'self' 'unsafe-inline' https://vercel.live https://*.vercel.live",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.openstreetmap.org https://*.tile.openstreetmap.org https://vercel.live https://*.vercel.live wss://*.vercel.live",
      // Vercel Live feedback toolbar frames itself in on deployments.
      "frame-src 'self' https://vercel.live https://*.vercel.live",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
  // Only send origin (not full URL) as referrer
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Deny camera by default. The field document receives a narrow override below.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(self)',
  },
]

if (isProd) {
  securityHeaders.push({
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  })
}

const nextConfig = {
  reactStrictMode: true,
  experimental: {
    agentUpgrade: 'security',
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        source: '/field/:path*',
        headers: [{
          key: 'Permissions-Policy',
          value: 'camera=(self), microphone=(), geolocation=(self)',
        }],
      },
    ]
  },
}

export default nextConfig
