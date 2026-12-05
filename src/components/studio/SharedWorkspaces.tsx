"use client";

// Gedeelde workspaces (docs/workspace-share.md): een galerij om workspaces van anderen te bekijken, te proberen, te
// bewaren, te stemmen en te reageren, en je eigen workspace te delen. Een los venster, te slepen aan de kop. Alleen
// geopend als iemand erom vraagt (`openSharedWorkspaces`), dus de studio merkt er niets van. Alles wat van de server
// komt is tekst en wordt als tekst getoond; een workspace gaat voor gebruik opnieuw door `cleanSharedPayload`.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { api, apiSend } from "@/lib/api";
import { WS } from "@/i18n/workspaceShare";
import { COMMENT_MAX, LOOK_NAMES, LOOKS, looksFromTemplate, NAME_MAX, ABOUT_MAX, type LooksLike, type SharedPayload, type SharedPreview, previewOf } from "@/lib/workspaceShare";
import { currentPayload, keepTry, revertTry, saveShared, tryShared, useTrying } from "@/lib/sharedTry";
import { TEMPLATES, type TemplateId } from "@/lib/hotkeys";
import { BUILT_IN_THEMES } from "@/lib/themes";
import { WorkspacePreview } from "./WorkspacePreview";
import { Select } from "./Select";
import { askConfirm, askText } from "./Dialog";
import { useDragWindow } from "./useDragWindow";
import { useEscClose } from "./useEscClose";
import "./sharedws.css";

interface Card {
  id: string;
  name: string;
  about: string;
  looksLike: string;
  preview: SharedPreview;
  votes: number;
  comments: number;
  createdAt: string;
  author: string;
  voted: boolean;
  mine: boolean;
  hidden?: boolean;
  removed?: boolean;
  reports?: number;
}
interface Comment {
  id: number;
  body: string;
  createdAt: string;
  author: string;
  mine: boolean;
  canRemove: boolean;
}
interface Detail extends Omit<Card, "comments"> {
  data: SharedPayload | null;
  admin: boolean;
  comments: Comment[];
}

type Tab = "browse" | "mine" | "share";

/** Een foutmelding voor mensen bij een antwoord van de server. */
async function problem(r: Response): Promise<string> {
  if (r.status === 401) return WS.signIn;
  const j = (await r.json().catch(() => null)) as { error?: string } | null;
  if (r.status === 429) return j?.error === "too many shared workspaces" ? WS.tooMany : j?.error === "too many today" ? WS.tooManyToday : WS.slow;
  if (r.status === 400) return WS.invalid;
  return WS.failed;
}

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};

/** Altijd gemount (HotkeysProvider): luistert of iemand het venster wil, en toont de balk van Try. */
export function SharedWorkspacesHost() {
  const [tab, setTab] = useState<Tab | null>(null);
  useEffect(() => {
    const open = (e: Event) => setTab(((e as CustomEvent).detail as Tab) ?? "browse");
    window.addEventListener("studio:shared-ws", open);
    return () => window.removeEventListener("studio:shared-ws", open);
  }, []);
  // In de studio zelf getekend (de stijl van zwevende vensters hangt aan .studio), ook vanuit Projects.
  const path = usePathname();
  const [root, setRoot] = useState<Element | null>(null);
  useEffect(() => {
    // Na een andere pagina (of als het wachtscherm plaatsmaakt voor de studio) staat er een nieuw .studio. Eens per
    // seconde kijken of het nog dezelfde is kost niets; een MutationObserver op de hele studio wel.
    const find = () => setRoot((r) => (r?.isConnected && r.matches(".studio") ? r : document.querySelector(".studio") ?? r ?? document.body));
    const t = window.setTimeout(find, 0);
    const iv = window.setInterval(find, 1000);
    return () => (window.clearTimeout(t), window.clearInterval(iv));
  }, [tab, path]);
  if (!root) return null;
  return createPortal(
    <>
      {tab && <SharedWorkspaces tab={tab} setTab={setTab} onClose={() => setTab(null)} />}
      <TryBar />
    </>,
    root,
  );
}

function TryBar() {
  const t = useTrying();
  if (!t) return null;
  return (
    <div className="swsbar" role="status">
      <span>{WS.trying(t.name)}</span>
      <button className="b" onClick={keepTry}>{WS.keep}</button>
      <button className="b dark" onClick={revertTry}>{WS.revert}</button>
    </div>
  );
}

function SharedWorkspaces({ tab, setTab, onClose }: { tab: Tab; setTab(t: Tab): void; onClose(): void }) {
  const win = useDragWindow("sharedWorkspaces", 720);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  useEscClose(() => (open ? setOpen(null) : onClose()));
  const say = useCallback((t: string) => {
    setNote(t);
    window.setTimeout(() => setNote((n) => (n === t ? "" : n)), 4000);
  }, []);
  return (
    <div className="edwin sws" role="dialog" aria-label={WS.title} style={{ ...win.style, width: 720 }}>
      <div className="edwin-h" {...win.handle}>
        <b>{WS.title}</b>
        <span className="xseg swstabs">
          {(["browse", "mine", "share"] as Tab[]).map((t) => (
            <button key={t} className={tab === t && !open ? "on" : ""} onClick={() => (setOpen(null), setTab(t))}>
              {t === "browse" ? WS.browse : t === "mine" ? WS.mine : WS.share}
            </button>
          ))}
        </span>
        <button className="x" title={WS.close} onClick={onClose}>×</button>
      </div>
      {note && <div className="swsnote">{note}</div>}
      {open ? (
        <DetailView id={open} onBack={() => setOpen(null)} say={say} />
      ) : tab === "share" ? (
        <ShareForm say={say} onShared={(id) => (setTab("mine"), setOpen(id))} />
      ) : (
        <Gallery key={tab} mine={tab === "mine"} onOpen={setOpen} say={say} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- galerij

function Gallery({ mine, onOpen, say }: { mine: boolean; onOpen(id: string): void; say(t: string): void }) {
  const [sort, setSort] = useState<"popular" | "new">("popular");
  const [like, setLike] = useState<"" | LooksLike>("");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Card[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = useRef(0);

  const load = useCallback(
    async (cursor: string | null) => {
      const g = ++gen.current;
      setBusy(true);
      try {
        const qs = new URLSearchParams({ sort, ...(like ? { like } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(cursor ? { cursor } : {}) });
        const r = await api(mine ? "/api/shared-workspaces/mine" : `/api/shared-workspaces?${qs}`);
        if (g !== gen.current) return;
        if (!r.ok) {
          say(await problem(r));
          setItems((v) => v ?? []);
          return;
        }
        const j = (await r.json()) as { items: Card[]; next?: string | null };
        setItems((v) => (cursor && v ? [...v, ...j.items] : j.items));
        setNext(j.next ?? null);
      } catch {
        if (g === gen.current) say(WS.failed);
      } finally {
        if (g === gen.current) setBusy(false);
      }
    },
    [mine, sort, like, q, say],
  );
  // Zoeken pas na een korte pauze in het typen.
  useEffect(() => {
    const t = window.setTimeout(() => void load(null), q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [load, q]);

  return (
    <div className="swsgal">
      {!mine && (
        <div className="swsfilter">
          <span className="xseg">
            <button className={sort === "popular" ? "on" : ""} onClick={() => setSort("popular")}>{WS.popular}</button>
            <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>{WS.newest}</button>
          </span>
          <label className="swslike">
            {WS.looksLike}
            <Select value={like} onChange={(e) => setLike(e.target.value as "" | LooksLike)}>
              <option value="">{WS.anything}</option>
              {LOOKS.map((l) => (
                <option key={l} value={l}>{LOOK_NAMES[l]}</option>
              ))}
            </Select>
          </label>
          <input className="swsq" type="search" placeholder={WS.search} value={q} maxLength={40} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      <div className="swsgrid">
        {items?.map((c) => (
          <button key={c.id} className={`swscard ${c.hidden || c.removed ? "off" : ""}`} onClick={() => onOpen(c.id)}>
            <WorkspacePreview p={c.preview} />
            <span className="swsname">{c.name}</span>
            <span className="swsmeta">
              <span>{WS.by(c.author)}</span>
              <span className={`swsv ${c.voted ? "on" : ""}`}>▲ {c.votes}</span>
              <span>💬 {c.comments}</span>
            </span>
            {(c.hidden || c.removed || !!c.reports) && (
              <span className="swstags">
                {c.hidden && <i>{WS.hiddenTag}</i>}
                {c.removed && <i>{WS.removedTag}</i>}
                {!!c.reports && <i>{WS.reportsTag(c.reports)}</i>}
              </span>
            )}
          </button>
        ))}
      </div>
      {items && !items.length && !busy && <div className="swsempty">{mine ? WS.emptyMine : WS.empty}</div>}
      {next && (
        <button className="b dark swsmore" disabled={busy} onClick={() => void load(next)}>
          {WS.loadMore}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- één workspace

function parts(p: SharedPayload | null): string[] {
  if (!p) return [];
  const out = [WS.partLayout, WS.partToolbar, WS.partHeaders, WS.partView];
  if (p.keys) out.push(WS.partKeys(TEMPLATES[p.keys.template]?.name ?? p.keys.template));
  if (p.mouse) out.push(WS.partMouse);
  if (p.theme) out.push(WS.partTheme(p.theme.name));
  else if (p.workspace.layout.theme) out.push(WS.partTheme(BUILT_IN_THEMES.find((t) => t.id === p.workspace.layout.theme)?.name ?? p.workspace.layout.theme));
  return out;
}

function DetailView({ id, onBack, say }: { id: string; onBack(): void; say(t: string): void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void api(`/api/shared-workspaces/${encodeURIComponent(id)}`).then(async (r) => {
      if (!live) return;
      if (!r.ok) {
        say(await problem(r));
        onBack();
        return;
      }
      setD((await r.json()) as Detail);
    });
    return () => {
      live = false;
    };
  }, [id, onBack, say]);

  if (!d) return <div className="swsdetail" />;
  const base = `/api/shared-workspaces/${encodeURIComponent(d.id)}`;
  const send = async (path: string, method: string, body?: unknown): Promise<Response | null> => {
    try {
      const r = body === undefined ? await api(path, { method }) : await apiSend(path, method, body);
      if (!r.ok) {
        say(await problem(r));
        return null;
      }
      return r;
    } catch {
      say(WS.failed);
      return null;
    }
  };
  const vote = async () => {
    const r = await send(`${base}/vote`, "POST", { on: !d.voted });
    if (r) {
      const j = (await r.json()) as { votes: number; voted: boolean };
      setD({ ...d, votes: j.votes, voted: j.voted });
    }
  };
  const post = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const r = await send(`${base}/comments`, "POST", { body: text });
    setBusy(false);
    if (r) {
      const c = (await r.json()) as Comment;
      setD({ ...d, comments: [...d.comments, c] });
      setText("");
    }
  };
  const report = async (commentId?: number) => {
    const reason = await askText(WS.reportAsk, { title: WS.reportTitle, ok: WS.reportTitle, cancel: "Cancel" });
    if (reason === null) return;
    if (await send(`${base}/report`, "POST", { ...(commentId ? { commentId } : {}), reason })) say(WS.reported);
  };
  const removeComment = async (c: Comment) => {
    if (!(await askConfirm(WS.removeAsk, { title: WS.deleteComment, ok: WS.deleteIt, danger: true }))) return;
    if (await send(`${base}/comments/${c.id}`, "DELETE")) setD({ ...d, comments: d.comments.filter((x) => x.id !== c.id) });
  };
  const setHidden = async (hidden: boolean) => {
    if (await send(base, "PATCH", { hidden })) setD({ ...d, hidden });
  };
  const del = async () => {
    if (!(await askConfirm(WS.deleteAsk(d.name), { title: WS.deleteIt, ok: WS.deleteIt, danger: true }))) return;
    if (await send(base, "DELETE")) onBack();
  };
  const remove = async () => {
    if (!(await askConfirm(WS.removeAsk, { title: WS.remove, ok: WS.remove, danger: true }))) return;
    if (await send(base, "PATCH", { removed: true })) onBack();
  };

  return (
    <div className="swsdetail">
      <div className="swstop">
        <button className="b dark" onClick={onBack}>‹ {WS.back}</button>
        <span className="swsgrow" />
        {d.mine && <button className="b dark" onClick={() => void setHidden(!d.hidden)}>{d.hidden ? WS.show : WS.hide}</button>}
        {d.mine && <button className="b dark danger" onClick={() => void del()}>{WS.deleteIt}</button>}
        {d.admin && !d.mine && <button className="b dark danger" onClick={() => void remove()}>{WS.remove}</button>}
        {!d.mine && <button className="b dark" onClick={() => void report()}>{WS.report}</button>}
      </div>
      <div className="swshero">
        <WorkspacePreview p={d.preview} big />
        <div className="swsinfo">
          <h3>{d.name}</h3>
          <div className="swsmeta">
            <span>{WS.by(d.author)}</span>
            {d.looksLike && <span>{WS.looksLike} {LOOK_NAMES[d.looksLike as LooksLike] ?? ""}</span>}
            <span>{ago(d.createdAt)}</span>
          </div>
          {d.about && <p className="swsabout">{d.about}</p>}
          <div className="swsparts">
            <span>{WS.includes}</span>
            {parts(d.data).map((p) => (
              <i key={p}>{p}</i>
            ))}
          </div>
          <div className="swsacts">
            <button className={`b ${d.voted ? "on" : "dark"} swsvote`} onClick={() => void vote()} title={d.voted ? WS.voted : WS.vote}>
              ▲ {d.votes}
            </button>
            <button className="b" disabled={!d.data} onClick={() => tryShared(d.id, d.name, d.data)}>{WS.tryIt}</button>
            <button className="b dark" disabled={!d.data} onClick={() => saveShared(d.id, d.name, d.data) && say(WS.saved)}>{WS.save}</button>
          </div>
        </div>
      </div>
      <div className="swscomments">
        <b>{WS.comments}</b>
        {!d.comments.length && <div className="swsempty">{WS.noComments}</div>}
        {d.comments.map((c) => (
          <div key={c.id} className="swscom">
            <div className="swscomh">
              <b>{c.author}</b>
              <span>{ago(c.createdAt)}</span>
              <span className="swsgrow" />
              {c.canRemove && <button className="swslink" onClick={() => void removeComment(c)}>{WS.deleteIt}</button>}
              {!c.mine && <button className="swslink" onClick={() => void report(c.id)}>{WS.report}</button>}
            </div>
            <div className="swscomb">{c.body}</div>
          </div>
        ))}
        <div className="swspost">
          <textarea value={text} maxLength={COMMENT_MAX} placeholder={WS.commentPh} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void post()} />
          <button className="b" disabled={!text.trim() || busy} onClick={() => void post()}>{WS.post}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- delen

function ShareForm({ say, onShared }: { say(t: string): void; onShared(id: string): void }) {
  const [keys, setKeys] = useState(true);
  const [mouse, setMouse] = useState(true);
  const first = currentPayload({ keys: true, mouse: false });
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [like, setLike] = useState<"" | LooksLike>(() => looksFromTemplate(first?.keys?.template as TemplateId | undefined));
  const [busy, setBusy] = useState(false);
  const payload = currentPayload({ keys, mouse });
  const share = async () => {
    if (!payload || !name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await apiSend("/api/shared-workspaces", "POST", { name, about, looksLike: like, data: payload });
      if (!r.ok) say(await problem(r));
      else {
        say(WS.shared);
        onShared(((await r.json()) as { id: string }).id);
      }
    } catch {
      say(WS.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="swsshare">
      <WorkspacePreview p={payload ? previewOf(payload) : null} big />
      <div className="swsform">
        <label>
          <span>{WS.name}</span>
          <input className="field" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span>{WS.about}</span>
          <textarea className="field" value={about} maxLength={ABOUT_MAX} placeholder={WS.aboutPh} onChange={(e) => setAbout(e.target.value)} />
        </label>
        <label>
          <span>{WS.looksLike}</span>
          <Select value={like} onChange={(e) => setLike(e.target.value as "" | LooksLike)}>
            <option value="">{WS.anything}</option>
            {LOOKS.map((l) => (
              <option key={l} value={l}>{LOOK_NAMES[l]}</option>
            ))}
          </Select>
        </label>
        <label className="chk">
          <input type="checkbox" checked={keys} onChange={(e) => setKeys(e.target.checked)} />
          {WS.withKeys}
        </label>
        <label className="chk">
          <input type="checkbox" checked={mouse} onChange={(e) => setMouse(e.target.checked)} />
          {WS.withMouse}
        </label>
        <div className="swsparts">
          <span>{WS.includes}</span>
          {parts(payload).map((p) => (
            <i key={p}>{p}</i>
          ))}
        </div>
        <button className="b" disabled={!payload || !name.trim() || busy} onClick={() => void share()}>{WS.shareGo}</button>
      </div>
    </div>
  );
}
