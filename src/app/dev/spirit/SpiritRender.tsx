"use client";

import { KEY_SPIRITS } from "@/content/keys";
import { KeySpirit3D } from "@/components/KeySpirit3D";

export function SpiritRender({ keyId }: { keyId: string }) {
  const spirit = KEY_SPIRITS.find((s) => s.id === keyId) ?? KEY_SPIRITS[0];
  return (
    <div style={{ position: "fixed", inset: 0, background: "transparent" }}>
      {/* Doorzichtig renderen: geen perkament, geen korrel, geen dev-knopje. */}
      <style>{`html, body { background: transparent !important; } body::after { display: none !important; } nextjs-portal { display: none !important; }`}</style>
      <KeySpirit3D spec={spirit.spec} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
