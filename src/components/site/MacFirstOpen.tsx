"use client";

import { useState } from "react";

/**
 * Tijdelijk, tot de Mac-build met een Apple Developer ID ondertekend en
 * genotariseerd is: macOS noemt een gedownloade app zonder notarisatie
 * "damaged". Het commando haalt de quarantainemarkering eraf. Weghalen
 * zodra de notarisatie in .github/workflows/desktop.yml staat.
 */
export const MAC_FIX = "xattr -cr /Applications/OhMyDAW.app";

export function MacFirstOpen({ title, why, steps, copy, copied }: { title: string; why: string; steps: string[]; copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="macfix">
      <b>{title}</b>
      <p>{why}</p>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <div className="cmd">
        <code>{MAC_FIX}</code>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(MAC_FIX).then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1600);
            });
          }}
        >
          {done ? copied : copy}
        </button>
      </div>
    </div>
  );
}
