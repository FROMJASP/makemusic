"use client";

// "Customize toolbar": de balk zoals hij is, met alles erin. Wat uit staat is grijs;
// klik erop en het gaat aan of uit. Eronder de plek van de balk, als vier kleine
// schermpjes. Zo min mogelijk tekst (Jasper, 2-12-2026).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { layoutNow, setLayout, TOOLBAR_PLACES, type ToolbarPlace, type ToolItem } from "@/lib/layout";
import { useLayout } from "./LayoutUI";

export function ToolbarCustomizer({ s, onClose }: { s: StudioDict; onClose(): void }) {
  const layout = useLayout();
  const hide = layout.toolbar?.hide ?? [];
  const place = layout.toolbar?.place ?? "top";
  const set = (next: { place?: ToolbarPlace; hide?: ToolItem[] }) => {
    const l = layoutNow();
    const cur = l.toolbar ?? { place: "top" as ToolbarPlace, hide: [] as ToolItem[] };
    setLayout({ ...l, toolbar: { ...cur, ...next } });
  };
  // Het voorbeeld is de balk op zijn echte maat (zoals hij nu in het venster staat,
  // liggend of staand) en wordt kleiner geschaald tot hij in het vak past.
  const vertical = place === "left" || place === "right";
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ w: number; h: number; k: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const real = document.querySelector(".work > .tools") as HTMLElement | null;
      const avail = box.current?.clientWidth ?? 800;
      const w = real?.offsetWidth ?? (vertical ? 76 : 1200);
      const h = real?.offsetHeight ?? (vertical ? 700 : 44);
      const maxH = vertical ? 380 : 120;
      setFit({ w, h, k: Math.min(1, avail / w, maxH / h) });
    };
    measure();
    const id = requestAnimationFrame(measure); // na het verhuizen van de balk
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", measure);
    };
  }, [vertical, place]);
  const toggle = (k: ToolItem) => set({ hide: hide.includes(k) ? hide.filter((x) => x !== k) : [...hide, k] });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  /** Een onderdeel in het voorbeeld: klikbaar, grijs als het uit staat. */
  const item = (k: ToolItem, node: React.ReactNode) => (
    <span
      className={`thc-p ${hide.includes(k) ? "off" : ""}`}
      title={s.toolItems[k]}
      onClickCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(k);
      }}
    >
      {node}
    </span>
  );
  const chev = <svg className="schev" viewBox="0 0 10 10" width="8" height="8" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;

  return (
    <div className="askover thc-over" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="thc tbc" role="dialog" aria-modal="true">
        <div className="thc-h">
          <b>{s.customizeToolbar}</b>
        </div>
        <div className="tbc-box" ref={box} style={fit ? { height: fit.h * fit.k } : undefined}>
        <div className={`tools tbc-demo ${vertical ? "vert" : ""}`} style={fit ? { width: fit.w, height: fit.h, transform: `scale(${fit.k})` } : undefined}>
          <div className="tgroup left">
            {item("views", (
              <span className="views seg intools">
                <button className="b dark on">{s.edit}</button>
                <button className="b dark">{s.mix}</button>
              </span>
            ))}
            {item("grid", (
              <button className="b dark gridbtn">
                <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden><path d="M1 1h10v10H1zM5 1v10M8 1v10M1 5h10M1 8h10" fill="none" stroke="currentColor" strokeWidth="1" opacity=".8" /></svg>
                <span className="num">{s.gridNames["1"]}</span>
                {chev}
              </button>
            ))}
            <div className="tempobox num">
              {item("tempo", (
                <span className="tempowrap">
                  <button className="v click tempo">92.00</button>
                  <span className="unit">BPM</span>
                </span>
              ))}
              {item("tap", <button className="tapin">{s.tap}</button>)}
            </div>
          </div>
          <div className="tgroup mid">
            <div className="transport">
              <button className="b play fixed" title={s.play}><svg className="ico" viewBox="0 0 12 12"><path d="M3 1.5v9l7-4.5z" fill="currentColor" /></svg></button>
              {item("record", <button className="b rec"><svg className="ico" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="currentColor" /></svg></button>)}
              {item("loop", <button className="b loop"><svg className="ico" viewBox="0 0 14 12"><path d="M2 8V5a2 2 0 0 1 2-2h7l-2-2M12 4v3a2 2 0 0 1-2 2H3l2 2" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg></button>)}
            </div>
          </div>
          <div className="tgroup right">
            <div className="row">
              {item("countIn", (
                <button className="b cibtn">
                  <svg className="ico" viewBox="0 0 14 14" width="14" height="14" aria-hidden><path d="M3 2.5v9M7 5v6.5M11 7.5v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              ))}
            </div>
          </div>
        </div>
        </div>
        <div className="tbc-places">
          {TOOLBAR_PLACES.map((p) => (
            <button key={p} className={`tbc-place ${p === place ? "on" : ""}`} title={s.toolbarPlaces[p]} onClick={() => set({ place: p })}>
              <span className={`scr at-${p}`}><i /></span>
              <span>{s.toolbarPlaces[p]}</span>
            </button>
          ))}
        </div>
        <div className="askb">
          <button className="b dark" onClick={() => set({ place: "top", hide: [] })}>{s.thReset}</button>
          <button className="b on" onClick={onClose}>{s.thDone}</button>
        </div>
      </div>
    </div>
  );
}
