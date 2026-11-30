"use client";

// Een vraag aan de gebruiker in de stijl van de studio, nooit het venster van de
// browser ("ohmydaw.com says"). `askConfirm` kan overal vandaan; `DialogHost`
// staat één keer in de studio (in HotkeysProvider) en tekent hem.

import { useEffect, useRef, useSyncExternalStore } from "react";

interface Ask {
  message: string;
  title?: string;
  ok: string;
  cancel: string;
  danger: boolean;
  resolve(v: boolean): void;
}

let current: Ask | null = null;
const listeners = new Set<() => void>();
const set = (a: Ask | null) => {
  current = a;
  listeners.forEach((l) => l());
};

/** Vraag om bevestiging; geeft true bij OK. Weggooien krijgt een rode knop. */
export function askConfirm(message: string, opts: { title?: string; ok?: string; cancel?: string; danger?: boolean } = {}): Promise<boolean> {
  // Een vraag die nog openstond telt als Annuleren.
  current?.resolve(false);
  return new Promise((resolve) =>
    set({ message, title: opts.title, ok: opts.ok ?? "OK", cancel: opts.cancel ?? "Cancel", danger: !!opts.danger, resolve }),
  );
}

export function DialogHost() {
  const ask = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => current,
    () => null,
  );
  const okRef = useRef<HTMLButtonElement>(null);
  const done = (v: boolean) => {
    ask?.resolve(v);
    set(null);
  };
  useEffect(() => {
    if (!ask) return;
    okRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        ask.resolve(false);
        set(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        ask.resolve(true);
        set(null);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [ask]);
  if (!ask) return null;
  return (
    <div className="askover" onPointerDown={(e) => e.target === e.currentTarget && done(false)}>
      <div className="ask" role="alertdialog" aria-modal="true">
        {ask.title && <b className="askt">{ask.title}</b>}
        <p>{ask.message}</p>
        <div className="askb">
          <button className="b dark" onClick={() => done(false)}>{ask.cancel}</button>
          <button ref={okRef} className={`b ${ask.danger ? "danger" : "on"}`} onClick={() => done(true)}>{ask.ok}</button>
        </div>
      </div>
    </div>
  );
}
