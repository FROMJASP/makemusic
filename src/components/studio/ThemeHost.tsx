"use client";

// Zet het thema bij het openen van de studio (theme.ts), haalt eigen thema's van het account, en
// opent het themavenster: View > Theme…, het macOS-menu (`view:theme`) of het event `studio:theme`.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { applyTheme, pullThemes } from "@/lib/theme";
import { applyLook, cleanLook } from "@/lib/look";
import { layoutNow } from "@/lib/layout";
import { dropMenuOwner, setMenuOwner } from "@/lib/appMenu";
import { ThemeWindow } from "./ThemeWindow";

/** Het themavenster openen, van waar ook. */
export function openThemeWindow() {
  window.dispatchEvent(new Event("studio:theme"));
}

export function ThemeHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    applyTheme();
    applyLook(cleanLook(layoutNow().look));
    void pullThemes();
    const show = () => setOpen((o) => !o);
    window.addEventListener("studio:theme", show);
    setMenuOwner("theme", { "view:theme": show });
    return () => {
      window.removeEventListener("studio:theme", show);
      dropMenuOwner("theme");
    };
  }, []);
  if (!open) return null;
  // In de studio zelf, zodat het venster de knoppen en kleuren van de studio heeft.
  const host = document.querySelector(".studio") ?? document.body;
  return createPortal(<ThemeWindow onClose={() => setOpen(false)} />, host);
}
