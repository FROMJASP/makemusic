import { DICTS, Lang, Dict } from "./dict";

/** De naam van de taalcookie, voor als er weer een taalkeuze komt. */
export const LANG_COOKIE = "lang";

/**
 * De app is voorlopig alleen Engels (Jasper, 29-11-2026). De Nederlandse
 * teksten blijven in de woordenboeken staan, maar worden niet getoond. Komt er
 * weer een taalkeuze, lees dan hier de cookie LANG_COOKIE uit.
 */
export const ONLY_LANG: Lang = "en";

export async function getLang(): Promise<Lang> {
  return ONLY_LANG;
}

export async function getDict(): Promise<{ lang: Lang; t: Dict }> {
  const lang = await getLang();
  return { lang, t: DICTS[lang] };
}
