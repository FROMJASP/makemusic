import { cookies } from "next/headers";
import { DICTS, isLang, Lang, Dict } from "./dict";

export const LANG_COOKIE = "lang";

/** Taal uit de cookie, met Nederlands als vertrekpunt. */
export async function getLang(): Promise<Lang> {
  const store = await cookies();
  const v = store.get(LANG_COOKIE)?.value;
  return isLang(v) ? v : "nl";
}

export async function getDict(): Promise<{ lang: Lang; t: Dict }> {
  const lang = await getLang();
  return { lang, t: DICTS[lang] };
}
