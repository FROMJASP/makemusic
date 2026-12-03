"use client";

// Setup > Audio, onderdeel MIDI: welke apparaten er zijn, met een lampje als er iets binnenkomt
// of uitgaat. Per ingang wat hij doet (noten spelen, alleen bedienen, Mackie Control, HUI), per
// uitgang MIDI-klok en MTC, en of de studio een externe klok volgt. Aansluiten en loskoppelen
// mag tijdens het draaien: een apparaat staat er binnen een seconde, en een paneel of koppeling
// van een apparaat dat terugkomt (zelfde naam) werkt meteen weer.

import { useEffect, useRef, useState } from "react";
import { engine, type MidiOutPort, type MidiPort } from "@/lib/engine";
import { editSet, type MidiSet } from "@/lib/midiMap";
import { useMidiMap, useMidiStatus } from "./MidiControl";
import { Select } from "./Select";
import { MIDI_CTL } from "@/i18n/midiCtl";

type Role = "notes" | "control" | "mcu" | "hui";

function roleOf(set: MidiSet, name: string): Role {
  const sf = set.surfaces.find((x) => x.input === name);
  if (sf) return sf.protocol;
  return set.controlPorts.includes(name) ? "control" : "notes";
}

/** De uitgang die bij een ingang hoort: dezelfde naam, anders de langste gedeelde begin. */
export function matchOutput(input: string, outputs: string[]): string | null {
  if (outputs.includes(input)) return input;
  const strip = (s: string) => s.toLowerCase().replace(/\b(in|out|input|output|midiin\d*|midiout\d*)\b/g, "").replace(/[^a-z0-9]/g, "");
  let best: string | null = null;
  let len = 0;
  for (const o of outputs) {
    const a = strip(input);
    const b = strip(o);
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    if (n > len && n >= 3) {
      best = o;
      len = n;
    }
  }
  return best;
}

function setRole(name: string, role: Role, outputs: string[]) {
  editSet((s) => {
    const surfaces = s.surfaces.filter((x) => x.input !== name);
    const controlPorts = s.controlPorts.filter((x) => x !== name);
    if (role === "control") controlPorts.push(name);
    if (role === "mcu" || role === "hui") surfaces.push({ input: name, output: matchOutput(name, outputs) ?? outputs[0] ?? name, protocol: role });
    return { ...s, surfaces, controlPorts };
  });
}

const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);

/** Een lampje dat oplicht als een teller verandert. */
function Lamp({ n }: { n: number | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (last.current !== undefined && n !== last.current) {
      const el = ref.current;
      el?.classList.add("on");
      const t = setTimeout(() => el?.classList.remove("on"), 180);
      last.current = n;
      return () => clearTimeout(t);
    }
    last.current = n;
  }, [n]);
  return <span ref={ref} className="lamp" />;
}

export function MidiDevices() {
  const map = useMidiMap();
  const set = map.sets.find((x) => x.id === map.active) ?? map.sets[0];
  const st = useMidiStatus();
  const [inputs, setInputs] = useState<MidiPort[] | null>(null);
  const [outputs, setOutputs] = useState<MidiOutPort[]>([]);
  useEffect(() => {
    let alive = true;
    const get = () =>
      void Promise.all([engine.midiPorts(), engine.midiOutputs().catch(() => [] as MidiOutPort[])])
        .then(([i, o]) => {
          if (!alive) return;
          setInputs(i);
          setOutputs(o);
        })
        .catch(() => alive && setInputs(null));
    get();
    const t = setInterval(get, 250);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (inputs === null) return null;
  const outNames = outputs.map((o) => o.name);
  // Wat de set kent maar nu niet aangesloten is, staat er gedimd bij (komt terug bij aansluiten).
  const goneIn = [...set.controlPorts, ...set.surfaces.map((x) => x.input)].filter((n) => !inputs.some((p) => p.name === n));
  const goneOut = [...set.out.clock, ...set.out.mtc].filter((n, i, a) => a.indexOf(n) === i && !outNames.includes(n));
  const clockIns = st.clocks.map(([n]) => n);
  return (
    <div className="midiins mididev">
      <div className="mh">
        <span>{MIDI_CTL.devices}</span>
      </div>
      {inputs.length + outputs.length === 0 && <p className="muted">{MIDI_CTL.noDevices}</p>}
      {inputs.length + goneIn.length > 0 && <div className="mcap">{MIDI_CTL.inputs}</div>}
      {inputs.map((p) => {
        const role = roleOf(set, p.name);
        const sf = set.surfaces.find((x) => x.input === p.name);
        const bpm = st.clocks.find(([n]) => n === p.name)?.[1];
        return (
          <div key={p.name} className={`mrow ${p.open ? "" : "muted"}`}>
            <Lamp n={p.activity} />
            <span className="mname" title={p.name}>{p.name}</span>
            {bpm !== undefined && <span className="mclock">{bpm.toFixed(1)}</span>}
            <Select value={role} onChange={(e) => setRole(p.name, e.target.value as Role, outNames)}>
              <option value="notes">{MIDI_CTL.roleNotes}</option>
              <option value="control">{MIDI_CTL.roleControl}</option>
              <option value="mcu">{MIDI_CTL.roleMcu}</option>
              <option value="hui">{MIDI_CTL.roleHui}</option>
            </Select>
            {sf && (
              <Select value={sf.output} onChange={(e) => editSet((s) => ({ ...s, surfaces: s.surfaces.map((x) => (x.input === p.name ? { ...x, output: e.target.value } : x)) }))}>
                {[...new Set([sf.output, ...outNames])].map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </Select>
            )}
          </div>
        );
      })}
      {goneIn.map((n) => (
        <div key={n} className="mrow muted" title={MIDI_CTL.offline}>
          <span className="lamp" />
          <span className="mname">{n}</span>
          <span className="mclock">{MIDI_CTL.offline}</span>
        </div>
      ))}
      {outputs.length + goneOut.length > 0 && <div className="mcap">{MIDI_CTL.outputs}</div>}
      {outputs.map((o) => (
        <div key={o.name} className={`mrow ${o.open ? "" : "muted"}`}>
          <Lamp n={o.activity} />
          <span className="mname" title={o.name}>{o.name}</span>
          <button className={`b mini ${set.out.clock.includes(o.name) ? "on" : ""}`} onClick={() => editSet((s) => ({ ...s, out: { ...s.out, clock: toggle(s.out.clock, o.name) } }))}>{MIDI_CTL.clockOut}</button>
          <button className={`b mini ${set.out.mtc.includes(o.name) ? "on" : ""}`} onClick={() => editSet((s) => ({ ...s, out: { ...s.out, mtc: toggle(s.out.mtc, o.name) } }))}>{MIDI_CTL.mtcOut}</button>
        </div>
      ))}
      {goneOut.map((n) => (
        <div key={n} className="mrow muted" title={MIDI_CTL.offline}>
          <span className="lamp" />
          <span className="mname">{n}</span>
          <span className="mclock">{MIDI_CTL.offline}</span>
        </div>
      ))}
      <div className="mrow">
        <span className="mname">{MIDI_CTL.mtcRate}</span>
        <Select value={String(set.out.mtcKind)} onChange={(e) => editSet((s) => ({ ...s, out: { ...s.out, mtcKind: Number(e.target.value) } }))}>
          {MIDI_CTL.rates.map((r, i) => (
            <option key={r} value={String(i)}>{r}</option>
          ))}
        </Select>
      </div>
      <div className="mrow">
        <span className="mname">{MIDI_CTL.follow}</span>
        <Select value={set.follow ?? ""} onChange={(e) => editSet((s) => ({ ...s, follow: e.target.value || null }))}>
          <option value="">{MIDI_CTL.followNone}</option>
          {[...new Set([...(set.follow ? [set.follow] : []), ...clockIns, ...inputs.map((p) => p.name)])].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </Select>
      </div>
    </div>
  );
}
