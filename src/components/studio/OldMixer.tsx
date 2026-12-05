"use client";
// Het oude losse Mix-venster (/studio/mixer, tot 0.206.0) bestaat niet meer: New Mix window is het volledige
// volgvenster. Een adres of venster van toen gaat daarheen; in de app sluit een venster van toen zichzelf
// (het hoofdvenster opent een nieuw Mix-venster met New Mix window).
import { useEffect } from "react";
import { hasEngine } from "@/lib/engine";

export function OldMixer() {
  useEffect(() => {
    const song = new URLSearchParams(window.location.search).get("song");
    if (hasEngine()) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().close()).catch(() => {});
      return;
    }
    if (song) window.location.replace(`/studio/window?song=${encodeURIComponent(song)}&win=mix-2`);
    else window.location.replace("/studio");
  }, []);
  return null;
}
