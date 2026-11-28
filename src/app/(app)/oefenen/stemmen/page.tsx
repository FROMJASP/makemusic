import { getDict } from "@/i18n/server";
import { PRACTICE } from "@/i18n/practice";
import { Flourish } from "@/components/Character";
import { PanelPage } from "@/components/PanelPage";
import { Tuner } from "@/components/Tuner";

export const dynamic = "force-dynamic";

export default async function TunerPage() {
  const { lang } = await getDict();
  const p = PRACTICE[lang];
  return (
    <PanelPage>
      <div className="mb-5 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">{p.tunerTitle}</h1>
        <Flourish flip />
      </div>
      <Tuner />
    </PanelPage>
  );
}
