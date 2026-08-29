import type { Metadata } from "next";
import { Fraunces, Nunito } from "next/font/google";
import "./globals.css";
import { Tabs } from "@/components/Tabs";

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" className={`${fraunces.variable} ${nunito.variable}`}>
      <body className="min-h-screen py-5 sm:py-8">
        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <Tabs />
          <div className="panel rise -mt-[2px] p-5 sm:p-7">{children}</div>
        </div>
      </body>
    </html>
  );
}
