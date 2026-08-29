import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "makemusic",
  description: "Leer muziek begrijpen door het te maken",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl">
      <body className="min-h-screen bg-stone-950 text-stone-200 antialiased">
        <header className="border-b border-stone-800">
          <div className="mx-auto flex max-w-5xl items-baseline gap-4 px-6 py-4">
            <Link href="/" className="text-sm font-semibold tracking-tight text-stone-100">
              makemusic
            </Link>
            <span className="text-xs text-stone-500">studio</span>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
