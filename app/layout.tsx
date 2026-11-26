import './globals.css'
import { Anton, Open_Sans } from 'next/font/google'

const anton = Anton({ weight: '400', subsets: ['latin'], variable: '--font-anton' })
const openSans = Open_Sans({ subsets: ['latin'], variable: '--font-open-sans' })

export const metadata = {
  metadataBase: new URL('https://tahalufdashboard.vercel.app'),
  title: {
    default: 'Tahaluf Performance Dashboard',
    template: '%s | Tahaluf Dashboard'
  },
  description: 'Executive Event Performance & Analytics Platform',
  applicationName: 'Tahaluf Dashboard',
  manifest: '/manifest.json',
  openGraph: {
    title: 'Tahaluf Performance Dashboard',
    description: 'Executive Event Performance & Analytics Platform',
    url: 'https://tahalufdashboard.vercel.app',
    siteName: 'Tahaluf Performance Dashboard',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Tahaluf Performance Dashboard',
        type: 'image/png'
      }
    ],
    locale: 'en_US',
    type: 'website'
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tahaluf Performance Dashboard',
    description: 'Executive Event Performance & Analytics Platform',
    images: ['/og-image.png']
  },
  icons: {
    icon: [
      { url: '/tahaluf-logo.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/apple-touch-icon.png', sizes: '512x512', type: 'image/png' }
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }
    ]
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Tahaluf'
  }
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#0a2442'
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${anton.variable} ${openSans.variable}`}>
      <head>
        <link rel="image_src" href="https://tahalufdashboard.vercel.app/og-image.png" />
      </head>
      <body className="font-sans antialiased text-white">
        {children}
      </body>
    </html>
  )
}
