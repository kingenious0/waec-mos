import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  const q = String(request.nextUrl.searchParams.get('q') || '').trim()
  const limit = Math.min(10, Math.max(1, Number(request.nextUrl.searchParams.get('limit') || '5')))
  if (!q) return NextResponse.json({ results: [] })

  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=gh&limit=' +
    String(limit) +
    '&q=' +
    encodeURIComponent(q)

  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WAEC-MOS/1.0 (exam-centre-geocoding)',
      },
      cache: 'no-store',
    })
    if (!res.ok) {
      return NextResponse.json({ results: [], error: `Nominatim ${res.status}` }, { status: 502 })
    }
    const data = await res.json()
    const results = Array.isArray(data)
      ? data.map((r: any) => ({
          lat: Number(r.lat),
          lng: Number(r.lon),
          display: String(r.display_name || ''),
          name: String(r.name || String(r.display_name || '').split(',')[0] || ''),
          address: r.address || {},
        }))
      : []
    return NextResponse.json({ results })
  } catch (err: any) {
    return NextResponse.json({ results: [], error: err?.message || 'Geocode failed' }, { status: 502 })
  }
}
