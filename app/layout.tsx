import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { FeatureFlagProvider } from '@/components/system/FeatureFlagProvider'
import { SystemTelemetry } from '@/components/system/SystemTelemetry'
import { MaintenanceBanner } from '@/components/system/MaintenanceBanner'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
  fallback: [
    'system-ui',
    '-apple-system',
    'BlinkMacSystemFont',
    'Segoe UI',
    'Roboto',
    'sans-serif',
  ],
})

export const metadata: Metadata = {
  title: 'WAEC MOS | National Operations Suite',
  description: 'Field verification and security dispatch platform for WAEC operations.',
  applicationName: 'WAEC Field',
  appleWebApp: {
    capable: true,
    title: 'WAEC Field',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      {
        url: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icon.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        url: '/favicon.ico',
      },
    ],
    apple: '/apple-icon.png',
    shortcut: '/favicon.ico',
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#121422',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`dark ${inter.variable}`}>
      <body className="antialiased font-sans">
        <FeatureFlagProvider>
          <SystemTelemetry />
          <MaintenanceBanner />
          {children}
        </FeatureFlagProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
