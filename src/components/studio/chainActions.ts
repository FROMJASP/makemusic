// Chains (docs/rack.md): het menu om de keten van een spoor als chain te bewaren, te laden, te importeren en te
// exporteren. Zonder JSX; het Edit-venster geeft wat het nodig heeft (`ChainHost`).

import type { MenuItem } from "./ContextMenu";
import { askConfirm, askText } from "./Dialog";
import { applyChain, chainFileName, chainFrom, missingIn, readChainFile, writeChainFile, type ChainData, type ChainPlugin } from "@/lib/chainClean";
import { chainList, deleteChain, renameChain, saveChain } from "@/lib/presets";
import { pluginLibrary } from "@/lib/pluginLibrary";
import type { TrackSpec } from "@/lib/song";
import { CHAIN } from "@/i18n/rack";

export interface ChainHost {
  /** Het spoor (of `__master` als nep-spoor met de inserts van de master). */
  track(strip: string): TrackSpec | null;
  tracks(): TrackSpec[];
  isInstrument(strip: string): boolean;
  /** De toestand van nu van de plug-ins van dit spoor, vlak voor het bewaren. */
  freshStates(strip: string): Promise<Record<string, string>>;
  /** Het spoor vervangen door het nieuwe (één undo-stap). */
  put(strip: string, next: TrackSpec, label: string): void;
  notice(msg: string): void;
  maxInserts: number;
}

/** De plug-in op deze computer: hetzelfde formaat en id uit het scannen. */
export function resolvePlugin(p: ChainPlugin): string | null {
  return pluginLibrary()?.plugins.find((x) => x.format === p.format && x.id === p.id)?.path ?? null;
}

let n = 0;
const newId = () => `fx${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function loadChain(h: ChainHost, strip: string, chain: ChainData, mode: "replace" | "append") {
  const tr = h.track(strip);
  if (!tr) return;
  h.put(strip, applyChain(tr, chain, h.tracks(), newId, mode, resolvePlugin, h.maxInserts), `${CHAIN.menu}: ${chain.name}`);
  const lib = pluginLibrary();
  const missing = lib ? missingIn(chain, (p) => !!resolvePlugin(p)) : [];
  h.notice(missing.length ? CHAIN.missing(missing) : CHAIN.loaded(chain.name));
}

async function current(h: ChainHost, strip: string, name: string): Promise<ChainData | null> {
  const tr = h.track(strip);
  if (!tr) return null;
  const fresh = await h.freshStates(strip).catch(() => ({}) as Record<string, string>);
  const withStates: TrackSpec = { ...tr, inserts: (tr.inserts ?? []).map((e) => (fresh[e.id] ? { ...e, state: fresh[e.id] } : e)) };
  return chainFrom(withStates, h.tracks(), name, h.isInstrument(strip));
}

function download(chain: ChainData) {
  const url = URL.createObjectURL(new Blob([writeChainFile(chain)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = chainFileName(chain.name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".omdchain,application/json";
    inp.onchange = () => resolve(inp.files?.[0] ?? null);
    inp.click();
  });
}

/** Een `.omdchain` lezen; bij succes ook in je lijst (als hij niet te groot is). */
export async function importChainFile(f: File): Promise<ChainData | null> {
  const chain = readChainFile(await f.text());
  if (chain) saveChain(chain.name || f.name.replace(/\.omdchain$/i, ""), chain);
  return chain;
}

export function chainItems(h: ChainHost, strip: string): MenuItem[] {
  const mine = chainList();
  const items: MenuItem[] = [
    { kind: "title", label: CHAIN.title },
    {
      label: CHAIN.save,
      onClick: async () => {
        const tr = h.track(strip);
        const name = await askText(CHAIN.saveAsk, { title: CHAIN.save, ok: CHAIN.saveOk, value: tr?.name ?? "" });
        if (!name?.trim()) return;
        const chain = await current(h, strip, name.trim());
        if (!chain) return;
        const p = saveChain(name, chain);
        h.notice(p ? CHAIN.saved(p.name) : CHAIN.tooBig);
      },
    },
    {
      label: CHAIN.exportFile,
      onClick: async () => {
        const tr = h.track(strip);
        const chain = await current(h, strip, tr?.name ?? "Chain");
        if (chain) download(chain);
      },
    },
    {
      kind: "choice",
      label: CHAIN.importFile,
      options: [{ label: CHAIN.replace, value: "replace" }, { label: CHAIN.add, value: "append" }],
      value: null,
      onPick: async (v) => {
        const f = await pickFile();
        if (!f) return;
        const chain = await importChainFile(f);
        if (!chain) return h.notice(CHAIN.importFailed);
        loadChain(h, strip, chain, v === "replace" ? "replace" : "append");
      },
    },
  ];
  if (mine.length) {
    items.push({ kind: "title", label: CHAIN.mine });
    for (const p of mine) {
      items.push({
        kind: "choice",
        label: p.name,
        options: [{ label: CHAIN.replace, value: "replace" }, { label: CHAIN.add, value: "append" }, { label: CHAIN.rename, value: "rename" }, { label: CHAIN.del, value: "delete" }],
        value: null,
        onPick: async (v) => {
          if (v === "replace" || v === "append") return loadChain(h, strip, p.chain, v);
          if (v === "rename") {
            const name = await askText(CHAIN.renameAsk, { title: CHAIN.rename, value: p.name, ok: CHAIN.rename });
            if (name?.trim()) renameChain(p.id, name);
            return;
          }
          if (await askConfirm(CHAIN.delAsk(p.name), { title: CHAIN.del, ok: CHAIN.del, danger: true })) deleteChain(p.id);
        },
      });
    }
  }
  return items;
}
