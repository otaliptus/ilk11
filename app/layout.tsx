import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { LiveAnnouncerProvider } from "@/components/live-announcer";
import { SkipLink } from "@/components/ui/skip-link";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "otaliptus · Günlük futbol oyunları",
  description: "Her gün yeni futbol soruları, kadro tahminleri ve arkadaşlarınla Düello.",
  manifest: "/manifest.json",
  icons: {
    icon: "/new_ball.svg",
    shortcut: "/new_ball.svg",
    apple: "/new_ball.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <SkipLink />
        <LiveAnnouncerProvider>{children}</LiveAnnouncerProvider>
      </body>
    </html>
  );
}
