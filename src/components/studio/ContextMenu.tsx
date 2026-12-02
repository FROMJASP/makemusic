"use client";

// Het rechtermuisknop-menu van de studio. Het menu van de browser (afbeelding
// opslaan, inspecteren) hoort niet in een DAW; waar het zin heeft staat ons
// eigen menu, zoals bij Click, Count In en een region.

import { useEffect, useRef, useState } from "react";

export type MenuItem =
  | { kind?: "item"; label: string; onClick(): void; checked?: boolean; disabled?: boolean; hint?: string }
  | { kind: "sep" }
  | { kind: "title"; label: string }
  | { kind: "custom"; render: () => React.ReactNode }
  /**
   * Eén regel met de keuzes ernaast (zoals pre-roll: Off 1 2 3 5 s) in plaats van
   * een regel per waarde. Met `onToggle` is de naam zelf een aan/uit-schakelaar.
   */
  | { kind: "choice"; label: string; title?: string; options: { label: string; value: number | string }[]; value: number | string | null; onPick(v: number | string): void; checked?: boolean; onToggle?(): void };

export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  /** Een tweede rechtermuisklik vlak na de eerste: de snelle handeling (zoals wissen). */
  onDouble?: () => void;
  at: number;
}

export function useContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  return {
    menu,
    open: (e: React.MouseEvent, items: MenuItem[], onDouble?: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      setMenu({ x: e.clientX, y: e.clientY, items, onDouble, at: e.timeStamp });
    },
    close: () => setMenu(null),
  };
}

export function ContextMenu({ menu, onClose }: { menu: MenuState | null; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  // Binnen het venster houden, ook rechts en onderaan.
  useEffect(() => {
    if (!menu) return;
    const el = box.current;
    const w = el?.offsetWidth ?? 200;
    const h = el?.offsetHeight ?? 200;
    const id = requestAnimationFrame(() =>
      setPos({ x: Math.min(menu.x, window.innerWidth - w - 6), y: Math.min(menu.y, window.innerHeight - h - 6) }),
    );
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "pointerdown" && box.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("blur", onClose);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", onClose);
    };
  }, [menu, onClose]);

  if (!menu) return null;
  const at = pos ?? { x: menu.x, y: menu.y };
  return (
    <div ref={box} className="ctxmenu" role="menu" style={{ left: at.x, top: at.y }} onContextMenu={(e) => {
        e.preventDefault();
        // Dubbel rechts klikken: het menu valt onder de muis, dus de tweede klik komt hier.
        if (menu.onDouble && e.timeStamp - menu.at < 450) {
          menu.onDouble();
          onClose();
        }
      }}>
      {menu.items.map((it, i) => {
        if (it.kind === "sep") return <hr key={i} />;
        if (it.kind === "title") return <div key={i} className="ttl">{it.label}</div>;
        if (it.kind === "custom") return <div key={i} className="custom">{it.render()}</div>;
        if (it.kind === "choice") {
          const toggle = it.onToggle;
          return (
            <div key={i} className="choice" title={it.title}>
              {toggle ? (
                <button role="menuitemcheckbox" aria-checked={!!it.checked} className={it.checked ? "checked" : ""} onClick={() => { toggle(); onClose(); }}>
                  <span className="mark">{it.checked ? "✓" : ""}</span>
                  <span>{it.label}</span>
                </button>
              ) : (
                <span className="lbl"><span className="mark" /><span>{it.label}</span></span>
              )}
              <span className="seg">
                {it.options.map((o) => (
                  <button key={o.value} role="menuitemradio" aria-checked={o.value === it.value} className={o.value === it.value ? "on" : ""} onClick={() => { it.onPick(o.value); onClose(); }}>
                    {o.label}
                  </button>
                ))}
              </span>
            </div>
          );
        }
        return (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            className={it.checked ? "checked" : ""}
            onClick={() => {
              it.onClick();
              onClose();
            }}
          >
            <span className="mark">{it.checked ? "✓" : ""}</span>
            <span>{it.label}</span>
            {it.hint && <kbd>{it.hint}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
