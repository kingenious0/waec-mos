import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { getServerUser } from '@/lib/auth/guard'
import { SysConsole } from '@/components/sys-console/SysConsole'

export const dynamic = 'force-dynamic'

/**
 * Stealth developer console guard (route protection):
 *  - unauthenticated            -> /login
 *  - authenticated non-owner    -> standard 404 (the page does not exist)
 *  - system owner               -> the control plane
 * Middleware also bounces cookie-less visitors to /login before this runs.
 */
export default async function SysConsolePage() {
  const cookieStore = await cookies()
  const fakeRequest = {
    cookies: {
      get: (name: string) => cookieStore.get(name),
    },
  } as unknown as NextRequest

  const user = await getServerUser(fakeRequest).catch(() => null)
  if (!user) redirect('/login')
  if (!user.isSystemOwner) notFound()

  return (
    <SysConsole
      owner={{
        id: user.id,
        name: user.name,
        role: user.role,
        regionName: user.regionName,
      }}
    />
  )
}
