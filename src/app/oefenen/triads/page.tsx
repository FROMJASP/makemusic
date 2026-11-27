import { getDict } from "@/i18n/server";
import { PRACTICE } from "@/i18n/practice";
import { Flourish } from "@/components/Character";
import { PanelPage } from "@/components/PanelPage";
import { TriadTrainer } from "@/components/TriadTrainer";

export const dynamic = "force-dynamic";

export default async function TriadPage() {
  const { lang } = await getDict();
  const p = PRACTICE[lang];
  return (
    <PanelPage>
      <div className="mb-3 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">{p.triadTitle}</h1>
        <Flourish flip />
      </div>
      <TriadTrainer />
    </PanelPage>
  );
}
