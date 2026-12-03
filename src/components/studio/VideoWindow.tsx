"use client";

// Het beeld van het videospoor (docs/video.md). Een gewoon <video>-element (stil: het
// geluid is een take op een eigen spoor en speelt via de motor) dat elk beeld de klok
// van de playhead leest (`videoClockNow`, gezet in showPos) en zich bijstuurt: tijdens
// afspelen met een iets andere snelheid (kleine verschillen) of een sprong (groter dan
// 0,2 s: zoeken, lus), bij stilstand precies het beeld op de cursor.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { timecodeAt, videoClockNow, type VideoRef } from "@/lib/video";
import { VIDEO } from "@/i18n/video";
import { useDragWindow } from "./useDragWindow";

/** Sprong in plaats van bijsturen boven dit verschil (seconden; minstens drie beelden). */
const JUMP = 0.12;

export function VideoView({ video, url }: { video: VideoRef; url: string | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const tc = useRef<HTMLDivElement>(null);
  const v = useRef(video);
  useLayoutEffect(() => {
    v.current = video;
  });

  useEffect(() => {
    let raf = 0;
    let shownTc = "";
    let out: boolean | null = null;
    // Hoe lang zoeken duurt (gemeten): een sprong mikt zoveel vooruit, zodat het beeld
    // na het zoeken gelijk loopt in plaats van achter.
    let lag = 0.06;
    let seekAt = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = ref.current;
      const vid = v.current;
      const { sec, playing } = videoClockNow();
      const label = timecodeAt(vid, sec);
      if (label !== shownTc && tc.current) tc.current.textContent = shownTc = label;
      if (!el || el.readyState < 1) return;
      const t = sec - vid.start;
      const outside = t < 0 || t >= vid.duration;
      if (outside !== out) {
        out = outside;
        wrap.current?.classList.toggle("out", outside);
      }
      if (outside) {
        if (!el.paused) el.pause();
        return;
      }
      if (playing) {
        el.dataset.drift = (t - el.currentTime).toFixed(4);
        if (el.paused) {
          el.playbackRate = 1;
          if (Math.abs(t - el.currentTime) > 0.5 / (vid.fps || 25)) seek(el, t + lag);
          void el.play().catch(() => {});
          return;
        }
        if (el.seeking) return;
        const d = t - el.currentTime;
        if (Math.abs(d) > Math.max(JUMP, 3 / (vid.fps || 25))) {
          el.playbackRate = 1;
          seek(el, t + lag);
        } else el.playbackRate = Math.max(0.75, Math.min(1.25, 1 + d * 4));
      } else {
        if (!el.paused) el.pause();
        el.playbackRate = 1;
        // Het midden van het beeld op de cursor: zo toont elke browser dat beeld.
        const fps = vid.fps || 25;
        const want = Math.min(vid.duration - 0.001, (Math.floor(t * fps + 1e-6) + 0.5) / fps);
        if (!el.seeking && Math.abs(el.currentTime - want) > 0.4 / fps) el.currentTime = want;
      }
    };
    function seek(el: HTMLVideoElement, to: number) {
      seekAt = performance.now();
      el.currentTime = Math.max(0, to);
    }
    const seeked = () => {
      if (!seekAt) return;
      // Zachte schatting, begrensd: een trage schijf maakt het niet ineens een seconde.
      lag = Math.max(0.02, Math.min(0.4, lag * 0.5 + ((performance.now() - seekAt) / 1000) * 0.5));
      seekAt = 0;
    };
    const el0 = ref.current;
    el0?.addEventListener("seeked", seeked);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el0?.removeEventListener("seeked", seeked);
    };
  }, []);

  return (
    <div ref={wrap} className="vidview" style={{ aspectRatio: video.width && video.height ? `${video.width} / ${video.height}` : "16 / 9" }}>
      {url ? <video ref={ref} src={url} muted playsInline preload="auto" /> : <div className="vidmiss">{VIDEO.missing}</div>}
      <div ref={tc} className="vidtc" />
    </div>
  );
}

const SIZE_KEY = "ohmydaw-video-width";

/** Zwevend videovenster: aan de titelbalk te verslepen, rechtsonder groter of kleiner. */
export function VideoFloat({ video, url, onClose, onDock }: { video: VideoRef; url: string | null; onClose(): void; onDock(): void }) {
  const [w, setW] = useState(() => {
    const n = typeof window === "undefined" ? 0 : Number(localStorage.getItem(SIZE_KEY));
    return n >= 200 && n <= 2000 ? n : 480;
  });
  // De eerste keer midden boven de tijdlijn, niet over de spoorkoppen.
  const win = useDragWindow("video", w, () => ({ x: Math.max(20, (window.innerWidth - w) / 2), y: 150 }));
  const grow = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = w;
    const move = (ev: PointerEvent) => setW(Math.max(200, Math.min(2000, w0 + ev.clientX - x0)));
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      try {
        localStorage.setItem(SIZE_KEY, String(Math.max(200, Math.min(2000, w0 + ev.clientX - x0))));
      } catch {}
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div className="fxwin vidwin" role="dialog" aria-label={VIDEO.window} style={{ ...win.style, width: w }}>
      <div className="wt" {...win.handle}>
        <span className="vidname">{video.name}</span>
        <span className="wtb">
          <button className="b dark" title={VIDEO.dock} aria-label={VIDEO.dock} onClick={onDock}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden><rect x="1" y="1.5" width="10" height="9" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M7.5 1.5v9" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button className="b dark" onClick={onClose} aria-label={VIDEO.close}>×</button>
        </span>
      </div>
      <VideoView video={video} url={url} />
      <div className="vidgrow" onPointerDown={grow} />
    </div>
  );
}
