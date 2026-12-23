import type { Metadata, Viewport } from "next";
import { Archivo, Spline_Sans_Mono } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

const sans = Archivo({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Spline_Sans_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "MXray", template: "%s · MXray" },
  description: "Check if an email address can receive mail, without sending one.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#10212b" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <header className="top">
          <Link href="/" className="brand">MXray</Link>
        </header>
        {children}
      </body>
    </html>
  );
}
