"use client";

// Een keuzelijst in de stijl van de studio, nooit de lijst van de browser. Van
// buiten gedraagt hij zich als <select>: `value` of `defaultValue`, `onChange`
// met `e.target.value`, `<option>`- en `<optgroup>`-kinderen, en `name` voor een
// formulier (een verborgen veld). De lijst opent onder de knop en blijft binnen
// beeld; pijltjes kiezen, Enter zet, Esc sluit, een letter springt erheen.

import { Children, Fragment, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Opt {
  value: string;
  label: React.ReactNode;
  text: string;
  disabled?: boolean;
  group?: string;
}

/** De opties uit de kinderen halen, ook in fragmenten en groepen. */
function optionsOf(children: React.ReactNode, group?: string): Opt[] {
  const out: Opt[] = [];
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const el = c as React.ReactElement<{ value?: unknown; children?: React.ReactNode; disabled?: boolean; label?: string }>;
    if (el.type === Fragment) {
      out.push(...optionsOf(el.props.children, group));
    } else if (el.type === "optgroup") {
      out.push(...optionsOf(el.props.children, el.props.label));
    } else if (el.type === "option") {
      const label = el.props.children;
      const text = Children.toArray(label).map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).join("");
      out.push({ value: String(el.props.value ?? text), label, text, disabled: el.props.disabled, group });
    }
  });
  return out;
}

export type SelectChange = { target: { value: string; name?: string }; currentTarget: { value: string }; stopPropagation(): void };

export function Select({
  value, defaultValue, onChange, name, disabled, title, className = "", autoFocus, onClick, onDoubleClick, children,
}: {
  onDoubleClick?: (e: React.MouseEvent) => void;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (e: SelectChange) => void;
  name?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
  autoFocus?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  children?: React.ReactNode;
}) {
  // Gedeelde kinderen (dezelfde lijst voor 150 spoorkoppen) lezen we één keer.
  const opts = useMemo(() => optionsOf(children), [children]);
  const [own, setOwn] = useState(String(defaultValue ?? opts[0]?.value ?? ""));
  const cur = value !== undefined ? String(value) : own;
  const chosen = opts.find((o) => o.value === cur);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);

  const pick = (v: string) => {
    setOpen(false);
    if (v === cur) return;
    if (value === undefined) setOwn(v);
    onChange?.({ target: { value: v, name }, currentTarget: { value: v }, stopPropagation() {} });
  };

  // Onder de knop, of erboven als er onder geen ruimte is; nooit buiten beeld.
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = Math.min(320, opts.length * 26 + 12);
    const up = r.bottom + h > window.innerHeight - 8 && r.top > h;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 160) - 8)), top: up ? r.top - h - 2 : r.bottom + 2, width: Math.max(r.width, 140), up });
  }, [open, opts.length]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "Escape") {
        stop();
        setOpen(false);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        stop();
        setHi((h) => {
          let n = h;
          for (let k = 0; k < opts.length; k++) {
            n = (n + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length;
            if (!opts[n].disabled) break;
          }
          return n;
        });
      } else if (e.key === "Enter" || e.key === " ") {
        stop();
        setHi((h) => {
          if (opts[h] && !opts[h].disabled) pick(opts[h].value);
          return h;
        });
      } else if (e.key.length === 1 && /\S/.test(e.key)) {
        // Een letter: naar de volgende optie die zo begint.
        stop();
        setHi((h) => {
          for (let k = 1; k <= opts.length; k++) {
            const n = (h + k) % opts.length;
            if (opts[n].text.toLowerCase().startsWith(e.key.toLowerCase())) return n;
          }
          return h;
        });
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
    // Alleen bij openen; de handlers lezen de opties van dat moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // De gemarkeerde optie in beeld houden.
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hi, open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`osel ${className} ${open ? "open" : ""}`}
        disabled={disabled}
        title={title}
        autoFocus={autoFocus}
        onDoubleClick={onDoubleClick}
        onClick={(e) => {
          onClick?.(e);
          e.stopPropagation();
          // Openen met de gekozen optie gemarkeerd.
          if (!open) setHi(Math.max(0, opts.findIndex((o) => o.value === cur)));
          setOpen((v) => !v);
        }}
      >
        <span className="sv">{chosen?.label ?? ""}</span>
        <svg className="schev" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
      {name && <input type="hidden" name={name} value={cur} />}
      {open && pos && typeof document !== "undefined" &&
        createPortal(
          <div ref={menu} className="selmenu" style={{ left: pos.left, top: pos.top, minWidth: pos.width }} role="listbox">
            {opts.map((o, i) => (
              <Fragment key={`${o.group ?? ""}-${o.value}-${i}`}>
                {o.group && (i === 0 || opts[i - 1].group !== o.group) && <div className="selgrp">{o.group}</div>}
                <button
                  type="button"
                  data-i={i}
                  role="option"
                  aria-selected={o.value === cur}
                  disabled={o.disabled}
                  className={`${i === hi ? "hi" : ""} ${o.value === cur ? "on" : ""}`}
                  onPointerEnter={() => setHi(i)}
                  onClick={() => pick(o.value)}
                >
                  <span className="mark">{o.value === cur ? "✓" : ""}</span>
                  {o.label}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
