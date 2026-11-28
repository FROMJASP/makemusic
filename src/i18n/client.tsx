"use client";

import { createContext, useContext } from "react";
import { DICTS, Dict, Lang } from "./dict";

const LangContext = createContext<{ lang: Lang; t: Dict }>({ lang: "en", t: DICTS.en });

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={{ lang, t: DICTS[lang] }}>{children}</LangContext.Provider>;
}

export function useT() {
  return useContext(LangContext);
}
