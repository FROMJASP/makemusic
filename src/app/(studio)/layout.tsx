import { Inter } from "next/font/google";
import "./studio.css";
import "./midi.css";
// Hier en niet in RegionClip: verify:theory laadt RegionClip (zoneAt) zonder CSS.
import "@/components/studio/regions.css";
import "@/components/studio/collections.css";
import { getLang } from "@/i18n/server";
import { HotkeysProvider } from "@/components/studio/Hotkeys";
import { AppOnly } from "@/components/studio/AppOnly";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** De studio: het hele venster is de DAW, met sneltoetsen die je zelf instelt. */
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <div className={inter.variable}>
      <AppOnly lang={lang}>
        <HotkeysProvider lang={lang}>{children}</HotkeysProvider>
      </AppOnly>
    </div>
  );
}
