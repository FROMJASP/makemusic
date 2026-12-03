"use client";

// Setup > Remote (docs/remote.md): de server aan of uit, koppelen met QR-code en
// code, en de gekoppelde apparaten met intrekken. Alleen in de app.

import { useEffect, useState } from "react";
import { askConfirm } from "@/components/studio/Dialog";
import "./remote-setup.css";

interface Info {
  enabled: boolean;
  running: boolean;
  port: number;
  urls: string[];
  error: string | null;
  pairing: { code: string; until: number; url: string; qr: string | null } | null;
  devices: { id: string; name: string; created: number; seen: number; online: boolean }[];
}

async function call(cmd: string, args?: Record<string, unknown>): Promise<Info | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<Info>(cmd, args).catch(() => null);
}

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : new Date(ms).toLocaleDateString();
};

export function RemoteSetup() {
  const [info, setInfo] = useState<Info | null>(null);
  const [old, setOld] = useState(false);

  // Zolang dit venster open is staat koppelen open (zelfde code tot hij verloopt).
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const r = await call("remote_get");
      if (!alive) return;
      if (!r) return setOld(true);
      setInfo(r.running ? ((await call("remote_pair", { open: true })) ?? r) : r);
    };
    void refresh();
    const id = setInterval(() => void refresh(), 15000);
    let un: (() => void) | null = null;
    void import("@tauri-apps/api/event").then(({ listen }) => listen("remote://devices", () => void call("remote_get").then((r) => alive && r && setInfo((cur) => ({ ...r, pairing: r.pairing ?? cur?.pairing ?? null }))))).then((u) => {
      if (alive) un = u;
      else u();
    });
    return () => {
      alive = false;
      clearInterval(id);
      un?.();
      void call("remote_pair", { open: false });
    };
  }, []);

  if (old) return <div className="remote-setup"><p className="dim">Update the app to use Remote.</p></div>;
  if (!info) return <div className="remote-setup" />;

  const toggle = async () => {
    const r = await call("remote_set", { enabled: !info.enabled });
    if (r?.running) setInfo((await call("remote_pair", { open: true })) ?? r);
    else if (r) setInfo(r);
  };

  return (
    <div className="remote-setup">
      <label className="rs-switch">
        <button role="switch" aria-checked={info.enabled} className={`sw ${info.enabled ? "on" : ""}`} onClick={() => void toggle()}><span /></button>
        <span>Phones and tablets on this network</span>
      </label>
      {info.error && <p className="rs-err">{info.error}</p>}
      {info.running && info.pairing && (
        <div className="rs-pair">
          {info.pairing.qr && <div className="rs-qr" dangerouslySetInnerHTML={{ __html: info.pairing.qr }} />}
          <div className="rs-code">
            <span className="big">{info.pairing.code.slice(0, 3)} {info.pairing.code.slice(3)}</span>
            <span className="dim">{info.urls[0] ?? `port ${info.port}`}</span>
          </div>
        </div>
      )}
      {info.running && <p className="dim small">Your computer may ask to allow incoming connections: choose Allow.</p>}
      {info.devices.length > 0 && (
        <ul className="rs-devs">
          {info.devices.map((d) => (
            <li key={d.id}>
              <span className={`dot ${d.online ? "on" : ""}`} />
              <span className="nm">{d.name}</span>
              <span className="dim">{d.online ? "connected" : ago(d.seen)}</span>
              <button
                className="b dark"
                onClick={async () => {
                  if (!(await askConfirm(`${d.name} can no longer control OhMyDAW until it pairs again.`, { title: "Revoke device?", ok: "Revoke", danger: true }))) return;
                  const r = await call("remote_revoke", { id: d.id });
                  if (r) setInfo((cur) => ({ ...r, pairing: r.pairing ?? cur?.pairing ?? null }));
                }}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
