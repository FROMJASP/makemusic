import { getDict } from "@/i18n/server";
import { LANGS } from "@/i18n/dict";
import { setLanguage } from "@/app/settings-actions";
import { Flourish } from "@/components/Character";
import { AudioSettings } from "@/components/AudioSettings";
import { PanelPage } from "@/components/PanelPage";
import { SITE } from "@/i18n/site";
import { UpdateSettings } from "@/components/UpdateCheck";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { lang, t } = await getDict();

  return (
    <PanelPage>
    <div>
      <div className="mb-6 flex items-center justify-center gap-3">
        <Flourish />
        <h1 className="display text-[26px] leading-none">{t.settingsTitle}</h1>
        <Flourish flip />
      </div>

      <section className="panel-soft mx-auto max-w-md p-5">
        <h2 className="label mb-1">{t.language}</h2>
        <p className="mb-4 text-[13px] text-[var(--ink-2)]">{t.languageHint}</p>

        <form action={setLanguage} className="flex flex-col gap-2">
          {LANGS.map((l) => (
            <button
              key={l.code}
              name="lang"
              value={l.code}
              className={`slot ${lang === l.code ? "slot-active" : ""} flex items-center gap-3 px-3.5 py-2.5 text-left`}
            >
              <span className="tile" style={{ width: 34, height: 34 }}>
                <span className="display text-[13px] uppercase">{l.code}</span>
              </span>
              <span className="display flex-1 text-[15px]">{l.label}</span>
              {lang === l.code && (
                <svg width="15" height="15" viewBox="0 0 14 14" aria-hidden>
                  <path
                    d="M1.5 7.5 5 11 12.5 2"
                    fill="none"
                    stroke="var(--sage-deep)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>
          ))}
        </form>
      </section>

      <div className="mt-3">
        <AudioSettings />
      </div>

      {/* AGPL: wie de app gebruikt, moet bij de broncode kunnen. */}
      <p className="mx-auto mt-6 max-w-md text-center text-[12.5px] text-[var(--ink-3)]">
        makemusic ·{" "}
        <a href="https://github.com/FROMJASP/makemusic" className="underline hover:text-[var(--ink)]">
          {SITE[lang].source}
        </a>
      </p>
      <UpdateSettings />
    </div>
    </PanelPage>
  );
}
