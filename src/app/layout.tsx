import type { Metadata } from "next";
import { Fraunces, Nunito } from "next/font/google";
import "./globals.css";
import { Tabs } from "@/components/Tabs";
import { getDict } from "@/i18n/server";
import { LangProvider } from "@/i18n/client";
import { CornerVine } from "@/components/Character";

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

  return (
    <html lang={lang} className={`${fraunces.variable} ${nunito.variable}`}>
      <body className="min-h-screen py-5 sm:py-8">
        <LangProvider lang={lang}>
          <div className="mx-auto w-full max-w-5xl px-5 sm:px-8">
            <Tabs
              labels={{ quests: t.tabQuests, pieces: t.tabPieces, settings: t.tabSettings }}
              brand={t.brand}
            />
            <div className="panel rise relative -mt-[2px] overflow-hidden p-5 sm:p-7">
              <CornerVine corner="tl" />
              <CornerVine corner="br" />
              <div className="relative">{children}</div>
            </div>
          </div>
        </LangProvider>
      </body>
    </html>
  );
}
