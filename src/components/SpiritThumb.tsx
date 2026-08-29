"use client";

import { KeySpirit } from "@/content/keys";
import { SpiritLive } from "./SpiritStage";

/** Het echte model, levend, op de plek van dit blokje. */
export function SpiritThumb({ spirit, size = 48 }: { spirit: KeySpirit; size?: number }) {
  return <SpiritLive spec={spirit.spec} size={size} />;
}
