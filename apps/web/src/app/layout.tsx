import type { Metadata } from "next";
import { Suspense } from "react";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import { HeaderFallback, SiteHeader } from "@/components/site-header";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const body = Public_Sans({ subsets: ["latin"], variable: "--font-public-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "CampusPass", template: "%s | CampusPass" },
  description: "Find, register for and attend events at colleges near you.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" className={`${display.variable} ${body.variable}`}>
      <body className="min-h-dvh">
        <Providers>
          {/* the header reads the URL (active link), which only exists at request time */}
          <Suspense fallback={<HeaderFallback />}>
            <SiteHeader />
          </Suspense>
          <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
