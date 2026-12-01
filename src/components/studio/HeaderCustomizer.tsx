"use client";

// "Customize track headers": hetzelfde spoor op vier hoogtes, met alle onderdelen
// erin. Wat uit staat is grijs; klik erop en het gaat aan of uit. Ernaast de lijst
// met wat elk onderdeel doet en bij welke hoogte het past, zodat je ziet wat wat is.
// Wijst de muis iets aan in het voorbeeld, dan licht de regel in de lijst op, en andersom.

import { useEffect, useState } from "react";
import type { StudioDict } from "@/i18n/studio";
import { DEFAULT_PARTS, layoutNow, setLayout, TRACK_PARTS, type TrackPart } from "@/lib/layout";
import { useLayout } from "./LayoutUI";
import { MeterFader } from "./MeterFader";
import { Knob } from "./MixWindow";
import { PART_SIZES, TakesChip, TrackHeadBody, type HeadSize } from "./TrackHead";

const SIZES: { size: HeadSize; h: number }[] = [
  { size: "xs", h: 30 },
  { size: "s", h: 44 },
  { size: "m", h: 64 },
  { size: "l", h: 112 },
];

export function HeaderCustomizer({ s, onClose }: { s: StudioDict; onClose(): void }) {
  const layout = useLayout();
  const parts = layout.parts;
  const [hover, setHover] = useState<TrackPart | null>(null);
  const toggle = (k: TrackPart) => {
    const l = layoutNow();
    setLayout({ ...l, parts: { ...l.parts, [k]: !l.parts[k] } });
  };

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
  const part = (k: TrackPart, node: React.ReactNode) => (
    <span
      className={`thc-p ${parts[k] ? "" : "off"} ${hover === k ? "hov" : ""}`}
      onClickCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(k);
      }}
      onPointerDownCapture={(e) => e.stopPropagation()}
      onMouseOver={() => setHover(k)}
      onMouseOut={() => setHover(null)}
      title={`${s.partNames[k]}: ${s.partHelp[k]}`}
    >
      {node}
    </span>
  );

  const demo = (size: HeadSize, h: number) => (
    <div className="lane trk thc-demo" style={{ width: parts.inserts && size !== "l" ? 530 : 340 }}>
      <div className={`hd th s-${size}`} style={{ height: h }}>
        <span className="cb" style={{ background: "#d9a23a" }} />
        <TrackHeadBody
          size={size}
          name={<div className="name"><span className="nm">{s.thDemoName}</span></div>}
          slots={{
            rec: part("rec", <button className="b rec">●</button>),
            monitor: part("monitor", <button className="b inp">I</button>),
            solo: part("solo", <button className="b solo">S</button>),
            mute: part("mute", <button className="b mute">M</button>),
            phase: part("phase", <button className="b phase">Ø</button>),
            extra: part("lanes", (
              <button className="b lanes"><svg className="ico" viewBox="0 0 10 10"><path d="M3 1v8l5-4z" fill="currentColor" /></svg></button>
            )),
            takes: part("takeCount", <TakesChip count={3} label={s.takes(3)} open={false} title={s.partNames.takeCount} />),
            input: part("input", (
              <span className="th-in num">
                <span className="sv">{s.input(1, true)}</span>
                <svg className="schev" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
              </span>
            )),
            pan: part("pan", (
              <div className="th-pan">
                <Knob value={0} title={s.partNames.pan} onChange={() => {}} />
                <span className="pv">C</span>
              </div>
            )),
            fader: part("volume", (
              <MeterFader vertical={size === "m" || size === "l"} db={0} meter={parts.meter} sources={() => [null]} title={s.partNames.volume} onChange={() => {}} />
            )),
            inserts: part("inserts", (
              <div className="tins">
                <span className="slot fx on">EQ</span>
                <span className="slot fx on">Compressor</span>
                <span className="slot fx add">+</span>
              </div>
            )),
          }}
        />
      </div>
    </div>
  );

  return (
    <div className="askover thc-over" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="thc" role="dialog" aria-modal="true">
        <div className="thc-h">
          <b>{s.customizeHeaders}</b>
          <p>{s.thIntro}</p>
        </div>
        <div className="thc-body">
          <div className="thc-demos">
            {SIZES.map(({ size, h }) => (
              <div key={size} className="thc-size">
                <span className="thc-lbl">{s.thSizes[size]} <small>{h} px</small></span>
                {demo(size, h)}
              </div>
            ))}
          </div>
          <div className="thc-list">
            {TRACK_PARTS.map((k) => (
              <button
                key={k}
                className={`thc-row ${parts[k] ? "on" : ""} ${hover === k ? "hov" : ""}`}
                onClick={() => toggle(k)}
                onMouseEnter={() => setHover(k)}
                onMouseLeave={() => setHover(null)}
              >
                <span className="sw" aria-hidden />
                <span className="nm">{s.partNames[k]}</span>
                <span className="help">{s.partHelp[k]}</span>
                <span className="fits">{s.thFits(PART_SIZES[k].map((z) => s.thSizes[z]).join(", "))}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="askb">
          <button className="b dark" onClick={() => setLayout({ ...layoutNow(), parts: { ...DEFAULT_PARTS } })}>{s.thReset}</button>
          <button className="b on" onClick={onClose}>{s.thDone}</button>
        </div>
      </div>
    </div>
  );
}
