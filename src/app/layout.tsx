import type { Metadata } from "next";
import { Fraunces, Nunito } from "next/font/google";
import "./globals.css";
import { TopBar } from "@/components/TopBar";
import { getDict } from "@/i18n/server";
import { LangProvider } from "@/i18n/client";
import { PRACTICE } from "@/i18n/practice";
import { DESKTOP } from "@/i18n/desktop";
import { PageTransition } from "@/components/PageTransition";
import { SpiritStage } from "@/components/SpiritStage";
import { db } from "@/db";
import { songs } from "@/db/schema";

const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["SOFT", "WONK"],
  variable: "--font-fraunces",
});

const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "makemusic",
  description: "Muziek leren door het te maken",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang, t } = await getDict();
  const written = await db.select({ id: songs.id }).from(songs);

  return (
    <html lang={lang} className={`${fraunces.variable} ${nunito.variable}`}>
      <body className="h-dvh overflow-hidden">
        <LangProvider lang={lang}>
          <SpiritStage>
          <div className="flex h-full flex-col">
            <TopBar
              labels={{
                quests: t.tabQuests,
                keys: t.tabKeys,
                pieces: t.tabPieces,
                practice: PRACTICE[lang].tabPractice,
                engine: DESKTOP[lang].tab,
                settings: t.tabSettings,
              }}
              count={t.pieces(written.length)}
            />
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-4">
              <PageTransition>{children}</PageTransition>
            </div>
          </div>
          </SpiritStage>
        </LangProvider>
      </body>
    </html>
  );
}
