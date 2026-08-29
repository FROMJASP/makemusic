"use client";

import { useEffect, useState } from "react";
import { KeySpirit } from "@/content/keys";
import { spiritThumb } from "@/lib/spiritThumb";
import { SpiritPortrait } from "./SpiritPortrait";

/**
 * Het echte 3D-model als plaatje. Valt terug op de getekende versie zolang de
 * render nog niet klaar is of als WebGL niet beschikbaar is.
 */
export function SpiritThumb({ spirit, size = 48 }: { spirit: KeySpirit; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    // Na de eerste verf, zodat een lange lijst niet blokkeert op het renderen.
    const id = requestAnimationFrame(() => setUrl(spiritThumb(spirit.id, spirit.spec, 160)));
    return () => cancelAnimationFrame(id);
  }, [spirit]);

  if (!url) return <SpiritPortrait spec={spirit.spec} size={size} />;

  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size, display: "block" }}
      draggable={false}
    />
  );
}
