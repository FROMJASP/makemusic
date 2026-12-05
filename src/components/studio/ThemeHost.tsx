"use client";

// Zet het thema bij het openen van de studio (theme.ts), haalt eigen thema's van het account, en
// opent Customize > Theme (sinds 0.220.0 een onderdeel van het ene Customize-venster): het macOS-menu (`view:theme`)
// of het event `studio:theme`.
import { useEffect } from "react";
import { applyTheme, pullThemes } from "@/lib/theme";
import { applyLook, cleanLook } from "@/lib/look";
import { layoutNow } from "@/lib/layout";
import { dropMenuOwner, setMenuOwner } from "@/lib/appMenu";
import { openCustomize } from "@/lib/customize";

/** Customize op Theme openen, van waar ook. */
export function openThemeWindow() {
  openCustomize("theme");
}

export function ThemeHost() {
  useEffect(() => {
    applyTheme();
    applyLook(cleanLook(layoutNow().look));
    void pullThemes();
    const show = () => openCustomize("theme", true);
    window.addEventListener("studio:theme", show);
    setMenuOwner("theme", { "view:theme": show });
    return () => {
      window.removeEventListener("studio:theme", show);
      dropMenuOwner("theme");
    };
  }, []);
  return null;
}
