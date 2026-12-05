import type { Metadata } from "next";
import { Fraunces, Nunito } from "next/font/google";
import "./globals.css";
import { getDict } from "@/i18n/server";
import { LangProvider } from "@/i18n/client";
import { UpdateNotice } from "@/components/UpdateCheck";
import { NewVersion } from "@/components/NewVersion";
import { CURSOR_SCRIPT } from "@/lib/cursor";
import { ACCENT_SCRIPT } from "@/lib/layout";
import { THEME_SCRIPT } from "@/lib/themes";
import { ASSET_GUARD } from "@/lib/assetGuard";

const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["SOFT", "WONK"],
  variable: "--font-fraunces",
});

const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "OhMyDAW",
  description: "A complete, free and open-source DAW for Windows, Mac and Linux: record, edit, mix and export.",
};

/**
 * Alleen wat site en app delen: lettertypes en taal. De app (tabbladen,
 * figuurtjes, vaste hoogte) zit in (app)/layout.tsx, de landingspagina in (site).
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getDict();
  return (
    <html lang={lang} className={`${fraunces.variable} ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ASSET_GUARD + CURSOR_SCRIPT + ACCENT_SCRIPT + THEME_SCRIPT }} />
      </head>
      <body>
        <LangProvider lang={lang}>
          {children}
          <UpdateNotice />
          <NewVersion />
        </LangProvider>
      </body>
    </html>
  );
}
