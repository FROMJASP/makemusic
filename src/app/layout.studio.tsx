// De root van de statische studio in de app (STUDIO_EXPORT=1, alleen bestanden
// *.studio.tsx tellen dan mee; zie next.config.ts). Zelfde lettertypes en
// scripts als layout.tsx, maar zonder cookies of server: taal is Engels, en geen
// NewVersion (het scherm wordt bijgewerkt met de app, via de updater).
import type { Metadata } from "next";
import { Fraunces, Nunito } from "next/font/google";
import "./globals.css";
import { LangProvider } from "@/i18n/client";
import { UpdateNotice } from "@/components/UpdateCheck";
import { CURSOR_SCRIPT } from "@/lib/cursor";
import { ACCENT_SCRIPT } from "@/lib/layout";
import { THEME_SCRIPT } from "@/lib/themes";

const fraunces = Fraunces({ subsets: ["latin"], axes: ["SOFT", "WONK"], variable: "--font-fraunces" });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = { title: "OhMyDAW" };

export default function StaticRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CURSOR_SCRIPT + ACCENT_SCRIPT + THEME_SCRIPT }} />
      </head>
      <body>
        <LangProvider lang="en">
          {children}
          <UpdateNotice />
        </LangProvider>
      </body>
    </html>
  );
}
