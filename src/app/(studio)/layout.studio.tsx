// De studio in de statische build (zie layout.studio.tsx in de root). Geen
// AppOnly: deze bestanden zitten alleen in de app.
import { Inter } from "next/font/google";
import "./studio.css";
import "./midi.css";
// Hier en niet in RegionClip: verify:theory laadt RegionClip (zoneAt) zonder CSS.
import "@/components/studio/regions.css";
import "@/components/studio/collections.css";
import { HotkeysProvider } from "@/components/studio/Hotkeys";
import { StaticShell } from "@/components/studio/StaticStudio";
import { CarryOver } from "@/components/studio/CarryOver";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export default function StaticStudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={inter.variable}>
      <StaticShell>
        <CarryOver>
          <HotkeysProvider lang="en">{children}</HotkeysProvider>
        </CarryOver>
      </StaticShell>
    </div>
  );
}
