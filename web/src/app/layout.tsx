import type { Metadata, Viewport } from "next"
import { Fraunces, Outfit, Geist_Mono } from "next/font/google"

import "./globals.css"

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
})

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["SOFT", "WONK"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "RoR Desk",
  description: "Goa Form I & XIV and Property Register, with the page images in chat.",
}

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#e8dcc6",
  viewportFit: "cover",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${fraunces.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="relative isolate flex min-h-full flex-col">{children}</body>
    </html>
  )
}
