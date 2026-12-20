import type { Metadata, Viewport } from 'next'
import './globals.css'
import './settings.css'
import './diary.css'
import './appearance.css'
import { RegisterSW } from '@/components/RegisterSW'
import { DisplayBoot } from '@/components/DisplayBoot'
import { BOOT_SCRIPT } from '@/lib/client/display'
import { BOOT_CSS, BOOT_MARKUP } from '@/lib/bootScreen'
import { BootGate } from '@/components/BootGate'

export const metadata: Metadata = {
  title: 'Gruntz Nutrition',
  description: 'Track meals, supplements and body weight alongside your workouts in Gruntz.',
  applicationName: 'Gruntz Nutrition',
  appleWebApp: { capable: true, title: 'Gruntz Nutrition', statusBarStyle: 'black-translucent' },
  icons: { icon: '/gruntz-nutrition.png', apple: '/icons/apple-touch-icon.png' },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
    { media: '(prefers-color-scheme: light)', color: '#f2f2f7' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Android: the keyboard shrinks the layout, so bottom sheets stay above it
  interactiveWidget: 'resizes-content',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* theme, accent, text size and motion before the first paint, so a choice made on this device never flashes */}
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT + ";if(location.pathname.endsWith('/index.html')){history.replaceState(history.state,'',location.pathname.slice(0,-10)+location.search+location.hash)};try{if(parent!==window){document.documentElement.dataset.theme=parent.document.documentElement.dataset.theme==='light'?'light':'dark'}}catch{}" }} />
        <style dangerouslySetInnerHTML={{ __html: BOOT_CSS }} />
      </head>
      <body>
        {/* the boot screen, painted with the HTML before any script (lib/bootScreen.ts) */}
        <div dangerouslySetInnerHTML={{ __html: BOOT_MARKUP }} suppressHydrationWarning />
        {children}
        <RegisterSW />
        <DisplayBoot />
        <BootGate />
      </body>
    </html>
  )
}
