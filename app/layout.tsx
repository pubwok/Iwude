import { ThemeProvider } from 'next-themes'
import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono, Cormorant_Garamond } from 'next/font/google'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist-sans' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['400','500','600','700'], variable: '--font-cormorant' })

export const metadata: Metadata = {
  title: { default: 'Iwude 2026 | Egbe Ajiroba Adimula Ile Ijesa', template: '%s | Iwude 2026' },
  description: 'A private, invitation-only Iwude 2026 celebration for Egbe Ajiroba Adimula Ile Ijesa members and their invited guests.',
  generator: 'v0.app',
  icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
}
export const viewport: Viewport = { colorScheme: 'light dark', themeColor: [{ media: '(prefers-color-scheme: light)', color: '#FAF9F6' },{ media: '(prefers-color-scheme: dark)', color: '#101412' }] }
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${geist.variable} ${geistMono.variable} ${cormorant.variable} bg-background`} suppressHydrationWarning><body className="antialiased"><ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>{children}</ThemeProvider></body></html>
}
