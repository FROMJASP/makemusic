import { getDict } from "@/i18n/server";
import { DESKTOP } from "@/i18n/desktop";
import { Flourish } from "@/components/Character";
import { PanelPage } from "@/components/PanelPage";
import { EnginePanel } from "@/components/EnginePanel";

export const dynamic = "force-dynamic";

export default async function EnginePage() {
  const { lang } = await getDict();
  return (
    <PanelPage>
      <div className="mb-5 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">{DESKTOP[lang].title}</h1>
        <Flourish flip />
      </div>
      <EnginePanel />
    </PanelPage>
  );
}
