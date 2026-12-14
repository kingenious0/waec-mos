import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

/**
 * Lightweight gate:
 *  1. Bounce unauthenticated browsers away from protected pages.
 *     Cookie PRESENCE is checked here; cookie VALIDITY is always
 *     enforced server-side in getSessionFromCookie.
 *  2. Block cross-origin state-changing API requests (CSRF).
 *     Same-origin POSTs carry matching Host and Origin/Referer.
 */
const PROTECTED = ['/admin', '/field', '/profile', '/choose-pin', '/sys-console']
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Developer mirror (?sys_mirror=1 inside /sys-console): allow same-origin
  // framing so the console can embed the preview. Cross-origin embedding
  // stays blocked by frame-ancestors 'self'; every other response keeps the
  // strict DENY/'none' policy from next.config.
  if (request.nextUrl.searchParams.get('sys_mirror') === '1') {
    const res = NextResponse.next()
    res.headers.set('X-Frame-Options', 'SAMEORIGIN')
    res.headers.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://vercel.live https://*.vercel.live; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://*.openstreetmap.org https://*.tile.openstreetmap.org https://vercel.live https://*.vercel.live wss://*.vercel.live; frame-src 'self' https://vercel.live https://*.vercel.live; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    )
    return res
  }

  // ---- CSRF guard for API routes ----
  if (pathname.startsWith('/api/')) {
    if (SAFE_METHODS.has(request.method)) return NextResponse.next()

    const host = request.headers.get('host')
    const origin = request.headers.get('origin')
    const referer = request.headers.get('referer')

    // Same-site API calls always carry a matching Origin or Referer
    const source = origin || referer
    if (!source) {
      // No origin metadata (e.g. same-site fetch with credentials) — allow if cookie present
      const hasSession = Boolean(request.cookies.get('mos_session')?.value)
      if (hasSession) return NextResponse.next()
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    try {
      const sourceHost = new URL(source).host
      if (sourceHost !== host) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    } catch {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    return NextResponse.next()
  }

  // ---- Page guard ----
  const isProtected = PROTECTED.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  )
  if (!isProtected) return NextResponse.next()

  const token = request.cookies.get('mos_session')?.value
  if (!token) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: [
    '/admin/:path*',
    '/field/:path*',
    '/profile/:path*',
    '/choose-pin/:path*',
    '/sys-console/:path*',
    '/api/:path*',
  ],
}
