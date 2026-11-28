import { TopBar } from "@/components/TopBar";
import { getDict } from "@/i18n/server";
import { PRACTICE } from "@/i18n/practice";
import { DESKTOP } from "@/i18n/desktop";
import { PageTransition } from "@/components/PageTransition";
import { SpiritStage } from "@/components/SpiritStage";
import { db } from "@/db";
import { songs } from "@/db/schema";

/** De app zelf: tabbladen bovenin, één scherm hoog, de inhoud scrollt. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { lang, t } = await getDict();
  const written = await db.select({ id: songs.id }).from(songs);

  return (
    <div className="h-dvh overflow-hidden">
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
    </div>
  );
}
