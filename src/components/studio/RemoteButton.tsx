"use client";

// Remote in de gereedschapsbalk (5-12-2026, docs/remote.md): een telefoontje dat kleurt en telt zodra er een apparaat
// verbonden is. Klik opent een klein paneel onder de knop (niet modaal) met de QR-code en de zes cijfers; staat Remote
// uit, dan zet de klik hem aan. Rechtsklik: apparaten, intrekken, uitzetten. Uit is geen open poort.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { onlineCount, remoteCall, remoteNow, setRemoteOpener, watchRemote, type RemoteInfo } from "@/lib/remoteStatus";
import type { MenuItem } from "./ContextMenu";
import { askConfirm } from "./Dialog";
import { useEscClose } from "./useEscClose";
import { PhoneIcon } from "./ToolIcons";
import { RB } from "@/i18n/remoteButton";
import "./remote-button.css";

function useRemote(): RemoteInfo | null {
  const [i, setI] = useState<RemoteInfo | null>(remoteNow);
  useEffect(() => watchRemote(setI), []);
  return i;
}

async function revoke(id: string, name: string) {
  if (!(await askConfirm(RB.revokeText(name), { title: RB.revokeTitle, ok: "Revoke", danger: true }))) return;
  await remoteCall("remote_revoke", { id });
}

/** Het rechtsklikmenu: apparaten met intrekken, en aan of uit. */
export function remoteMenu(info: RemoteInfo | null, open: () => void): MenuItem[] {
  const devs = info?.devices ?? [];
  return [
    { label: RB.pair, onClick: open },
    { kind: "sep" },
    { kind: "title", label: RB.devices },
    ...(devs.length
      ? devs.map((d): MenuItem => ({ label: RB.revoke(d.name), hint: d.online ? RB.connected : undefined, onClick: () => void revoke(d.id, d.name) }))
      : [{ label: RB.none, disabled: true, onClick: () => {} } as MenuItem]),
    { kind: "sep" },
    info?.enabled
      ? { label: RB.turnOff, onClick: () => void remoteCall("remote_set", { enabled: false }) }
      : { label: RB.turnOn, onClick: () => void remoteCall("remote_set", { enabled: true }) },
  ];
}

export function RemoteButton({ onMenu }: { onMenu(e: React.MouseEvent, items: MenuItem[]): void }) {
  const info = useRemote();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const count = onlineCount(info);

  const show = async () => {
    setOpen(true);
    const cur = remoteNow() ?? (await remoteCall("remote_get"));
    if (!cur?.running) await remoteCall("remote_set", { enabled: true });
    await remoteCall("remote_pair", { open: true });
  };
  const hide = () => {
    setOpen(false);
    void remoteCall("remote_pair", { open: false });
  };
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  });
  useEffect(() => {
    setRemoteOpener(() => void showRef.current());
    return () => setRemoteOpener(null);
  }, []);

  return (
    <>
      <button
        ref={btn}
        className={`b cibtn rmbtn ${count ? "live" : info?.running ? "up" : ""} ${open ? "on" : ""}`}
        title={RB.title}
        data-remote
        onClick={() => (open ? hide() : void show())}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu(e, remoteMenu(info, () => void show()));
        }}
      >
        <PhoneIcon />
        {count > 0 && <span className="rmcount">{count}</span>}
      </button>
      {open && <RemotePanel anchor={btn} info={info} onClose={hide} />}
    </>
  );
}

function RemotePanel({ anchor, info, onClose }: { anchor: React.RefObject<HTMLButtonElement | null>; info: RemoteInfo | null; onClose(): void }) {
  useEscClose(onClose);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      const w = box.current?.offsetWidth ?? 240;
      if (!r) return;
      const below = r.bottom + 6 + (box.current?.offsetHeight ?? 300) < window.innerHeight;
      setPos({ x: Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)), y: below ? r.bottom + 6 : Math.max(8, r.top - 6 - (box.current?.offsetHeight ?? 300)) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, info?.pairing?.qr]);
  // Een klik ernaast sluit (niet modaal: die klik doet ook gewoon wat hij moest doen).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [anchor, onClose]);
  // De code blijft open zolang het paneel open is.
  useEffect(() => {
    const id = setInterval(() => void remoteCall("remote_pair", { open: true }), 15000);
    return () => clearInterval(id);
  }, []);
  const p = info?.running ? info.pairing : null;
  const online = info?.devices.filter((d) => d.online) ?? [];
  return createPortal(
    <div ref={box} className="rmpop" role="dialog" aria-label={RB.title} style={pos ? { left: pos.x, top: pos.y } : { visibility: "hidden" }}>
      {info?.error ? (
        <div className="rm-err">{info.error}</div>
      ) : p ? (
        <>
          {p.qr && <div className="rm-qr" dangerouslySetInnerHTML={{ __html: p.qr }} />}
          <div className="rm-code">{p.code.slice(0, 3)} {p.code.slice(3)}</div>
          <div className="rm-hint">{RB.scan}</div>
          <div className="rm-hint dim">{RB.wifi}</div>
        </>
      ) : (
        <div className="rm-hint dim">{RB.starting}</div>
      )}
      {online.length > 0 && (
        <ul className="rm-devs">
          {online.map((d) => <li key={d.id}><i />{d.name}</li>)}
        </ul>
      )}
    </div>,
    (anchor.current?.closest(".studio") as HTMLElement | null) ?? document.body,
  );
}
