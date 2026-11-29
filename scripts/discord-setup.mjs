// Richt de Discord-server van OhMyDAW in. Herhaalbaar: zoekt alles eerst op
// naam en maakt alleen aan wat ontbreekt. Wist alleen de standaardkanalen die
// Discord bij een nieuwe server zet (algemeen, Algemeen en hun categorieën).
// Draaien: node scripts/discord-setup.mjs (leest ~/.secrets/discord-ohmydaw.env).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const G = "1576414503053164675";
const SITE = "https://ohmydaw.com";
const API = "https://discord.com/api/v10";
const env = readFileSync(`${homedir()}/.secrets/discord-ohmydaw.env`, "utf8");
const TOKEN = env.match(/^DISCORD_BOT_TOKEN=(.+)$/m)?.[1]?.trim();
if (!TOKEN) throw new Error("geen DISCORD_BOT_TOKEN in ~/.secrets/discord-ohmydaw.env");
const H = { Authorization: `Bot ${TOKEN}`, "Content-Type": "application/json", "X-Audit-Log-Reason": "OhMyDAW server setup" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, body) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429) { const j = await r.json(); await sleep((j.retry_after ?? 1) * 1000 + 200); continue; }
    if (r.status >= 500) { await sleep(1500 * (i + 1)); continue; }
    const t = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t.slice(0, 400)}`);
    return t ? JSON.parse(t) : null;
  }
  throw new Error("rate limited");
}
const log = (...a) => console.log(...a);
const bits = (...x) => x.reduce((a, v) => a | v, 0n).toString();
const P = {
  view: 1n << 10n, send: 1n << 11n, sendThreads: 1n << 38n, createPub: 1n << 35n, react: 1n << 6n, history: 1n << 16n,
  connect: 1n << 20n, speak: 1n << 21n, kick: 1n << 1n, ban: 1n << 2n, auditLog: 1n << 7n, manageMsg: 1n << 13n,
  mute: 1n << 22n, deafen: 1n << 23n, move: 1n << 24n, nick: 1n << 27n, manageThreads: 1n << 34n, timeout: 1n << 40n,
};
const T = { text: 0, voice: 2, category: 4, news: 5, forum: 15 };

// ------------------------------------------------------------------ rollen
const roles = await api("GET", `/guilds/${G}/roles`);
async function ensureRole(name, data) {
  let r = roles.find((x) => x.name === name);
  if (!r) { r = await api("POST", `/guilds/${G}/roles`, { name, ...data }); roles.push(r); log("rol +", name); } else log("rol =", name);
  return r;
}
const mod = await ensureRole("Moderator", {
  color: 0x5fe08a, hoist: true, mentionable: true,
  permissions: bits(P.kick, P.ban, P.auditLog, P.manageMsg, P.mute, P.deafen, P.move, P.nick, P.manageThreads, P.timeout),
});
const tester = await ensureRole("Tester", { color: 0xf5c542, hoist: false, mentionable: true, permissions: "0" });
const everyone = G;

// ------------------------------------------------------------------ kanalen
let channels = await api("GET", `/guilds/${G}/channels`);
// De standaardkanalen van een nieuwe server weg, voordat er iets van ons staat.
const DEFAULTS = ["algemeen", "Algemeen", "general", "General", "Tekstkanalen", "Spraakkanalen", "Text Channels", "Voice Channels"];
const ours = channels.some((c) => c.name.includes("｜") || c.name.includes("━━"));
if (!ours) {
  for (const c of channels.filter((c) => DEFAULTS.includes(c.name))) {
    await api("DELETE", `/channels/${c.id}`);
    log("weg", c.name);
  }
  channels = await api("GET", `/guilds/${G}/channels`);
}
const find = (name, type) => channels.find((c) => c.name === name && (type === undefined || c.type === type));
async function ensure(name, type, extra = {}) {
  let c = find(name, type);
  if (!c) { c = await api("POST", `/guilds/${G}/channels`, { name, type, ...extra }); channels.push(c); log("kanaal +", name); }
  else {
    // Bijwerken wat het script beheert: plek, onderwerp en rechten.
    const patch = {};
    for (const k of ["parent_id", "topic", "position", "permission_overwrites"]) if (extra[k] !== undefined) patch[k] = extra[k];
    if (Object.keys(patch).length) c = await api("PATCH", `/channels/${c.id}`, patch);
    log("kanaal =", name);
  }
  return c;
}
const readOnly = [
  { id: everyone, type: 0, allow: bits(P.view, P.history, P.react), deny: bits(P.send, P.sendThreads, P.createPub) },
  { id: mod.id, type: 0, allow: bits(P.send), deny: "0" },
];
const staffOnly = [
  { id: everyone, type: 0, allow: "0", deny: bits(P.view) },
  { id: mod.id, type: 0, allow: bits(P.view, P.send, P.history), deny: "0" },
];

const catStart = await ensure("━━ 📌 START ━━", T.category, { position: 0 });
const catCommunity = await ensure("━━ 💬 COMMUNITY ━━", T.category, { position: 1 });
const catApp = await ensure("━━ 🎛️ OHMYDAW ━━", T.category, { position: 2 });
const catVoice = await ensure("━━ 🔊 VOICE ━━", T.category, { position: 3 });
const catStaff = await ensure("━━ 🔒 STAFF ━━", T.category, { position: 4, permission_overwrites: staffOnly });

const welcome = await ensure("👋｜welcome", T.text, { parent_id: catStart.id, position: 0, topic: `Welcome to OhMyDAW. ${SITE}`, permission_overwrites: readOnly });
const rules = await ensure("📜｜rules", T.text, { parent_id: catStart.id, position: 1, topic: "Be kind, share music, help each other.", permission_overwrites: readOnly });
const ann = await ensure("📢｜announcements", T.text, { parent_id: catStart.id, position: 2, topic: "News about OhMyDAW.", permission_overwrites: readOnly });
await ensure("📝｜patch-notes", T.text, { parent_id: catStart.id, position: 3, topic: "What changed in OhMyDAW, version by version.", permission_overwrites: readOnly });

const general = await ensure("💬｜general", T.text, { parent_id: catCommunity.id, position: 0, topic: "Talk about anything music." });
await ensure("🎧｜show-your-music", T.text, { parent_id: catCommunity.id, position: 1, topic: "Share what you made in OhMyDAW (or anywhere). Feedback welcome." });
await ensure("🎼｜theory-and-questions", T.text, { parent_id: catCommunity.id, position: 2, topic: "Chords, keys, rhythm, why something sounds the way it does." });
await ensure("🎸｜gear-and-setup", T.text, { parent_id: catCommunity.id, position: 3, topic: "Audio interfaces, mics, guitars, latency, headphones." });
await ensure("🇳🇱｜nederlands", T.text, { parent_id: catCommunity.id, position: 4, topic: "Voor wie liever Nederlands praat." });
await ensure("🍿｜off-topic", T.text, { parent_id: catCommunity.id, position: 5 });

await ensure("❓｜help", T.text, { parent_id: catApp.id, position: 0, topic: `Stuck in OhMyDAW? Ask here. ${SITE}` });
await ensure("💡｜feedback-and-ideas", T.text, { parent_id: catApp.id, position: 1, topic: "What should OhMyDAW do next? What feels wrong?" });
await ensure("🐞｜bug-reports", T.text, { parent_id: catApp.id, position: 2, topic: "Something broken? Tell us what you did, what happened, and your browser or OS. Screenshots help." });
const contrib = await ensure("💻｜contributing", T.text, { parent_id: catApp.id, position: 4, topic: "Building OhMyDAW together: code, sounds, translations. Start with CONTRIBUTING.md: https://github.com/FROMJASP/ohmydaw/blob/dev/CONTRIBUTING.md" });
const github = await ensure("🔧｜github", T.text, { parent_id: catApp.id, position: 5, topic: "New issues, pull requests and releases from GitHub.", permission_overwrites: readOnly });
await ensure("🧪｜testing", T.text, {
  parent_id: catApp.id, position: 3, topic: "Try new versions on dev.ohmydaw.com before they go live.",
  permission_overwrites: [{ id: everyone, type: 0, allow: "0", deny: bits(P.view) }, { id: tester.id, type: 0, allow: bits(P.view, P.send, P.history), deny: "0" }, { id: mod.id, type: 0, allow: bits(P.view, P.send, P.history), deny: "0" }],
});

await ensure("🎹 Jam room", T.voice, { parent_id: catVoice.id, position: 0 });
await ensure("🎧 Listening room", T.voice, { parent_id: catVoice.id, position: 1 });

await ensure("staff-chat", T.text, { parent_id: catStaff.id, position: 0, permission_overwrites: staffOnly });
await ensure("site-activity", T.text, { parent_id: catStaff.id, position: 1, topic: "Signups, errors and deploys from ohmydaw.com.", permission_overwrites: staffOnly });

// ------------------------------------------------------------------ server
await api("PATCH", `/guilds/${G}`, {
  description: "OhMyDAW: a free, open-source DAW in your browser. Write, record and mix songs, and learn music theory while you do.",
  system_channel_id: general.id,
  rules_channel_id: rules.id,
  verification_level: 1,
  default_message_notifications: 1,
  explicit_content_filter: 2,
});
log("server bijgewerkt");

// ------------------------------------------------------------------ teksten
// Eén bericht per kanaal van de bot; staat het er al, dan wordt het bijgewerkt.
const me = await api("GET", "/users/@me");
async function pin(ch, content) {
  const msgs = await api("GET", `/channels/${ch.id}/messages?limit=20`);
  const mine = msgs.find((m) => m.author.id === me.id);
  const body = { content, allowed_mentions: { parse: [] }, flags: 4 };
  if (mine) { await api("PATCH", `/channels/${ch.id}/messages/${mine.id}`, body); log("tekst =", ch.name); }
  else { await api("POST", `/channels/${ch.id}/messages`, body); log("tekst +", ch.name); }
}
await pin(welcome, [
  "# Welcome to OhMyDAW 🎛️",
  "",
  "OhMyDAW is a free, open-source DAW that runs in your browser (and as a desktop app). Write chords, record yourself, program drums, mix, and export, while the app explains the music theory behind what you play.",
  "",
  `🌐 **Open the studio:** ${SITE}`,
  "💻 **Source code:** <https://github.com/FROMJASP/ohmydaw>",
  "",
  "**Where to go**",
  "• 💬｜general for anything music",
  "• 🎧｜show-your-music to share what you made",
  "• ❓｜help when you're stuck, 🐞｜bug-reports when something breaks",
  "• 💡｜feedback-and-ideas for what we should build next",
  "• 🇳🇱｜nederlands als je liever Nederlands praat",
].join("\n"));
await pin(rules, [
  "# Rules",
  "",
  "1. **Be kind.** Everyone here is learning, including us.",
  "2. **Feedback on music is about the music**, never the person. Say what works too.",
  "3. **Only share music you made** or have the rights to.",
  "4. **No spam or self-promo** outside 🎧｜show-your-music.",
  "5. **Keep it safe for work.** No hate, harassment or NSFW content.",
  "6. **English in most channels**, Nederlands in 🇳🇱｜nederlands.",
  "",
  "Moderators can remove anything that breaks these rules. Questions? Ask a Moderator.",
].join("\n"));
await pin(ann, [
  "# OhMyDAW is live 🎉",
  "",
  `The studio runs at ${SITE}. Sign in with Google, Discord or email, start a project, and make some noise.`,
  "New versions and what changed show up here and in 📝｜patch-notes.",
].join("\n"));

await pin(contrib, [
  "# Help build OhMyDAW 💻",
  "",
  "OhMyDAW is open source (AGPL-3.0). Code, synthesized sounds, translations, docs and bug reports are all welcome.",
  "",
  "1. Read **CONTRIBUTING.md**: <https://github.com/FROMJASP/ohmydaw/blob/dev/CONTRIBUTING.md>",
  "2. Pick an issue, `good first issue` is a good start: <https://github.com/FROMJASP/ohmydaw/labels/good%20first%20issue>",
  "3. Something big? Say hi here first, so we agree on the approach before you build.",
  "",
  "Pull requests go into the `dev` branch. Every pull request is checked automatically and reviewed by the maintainer.",
].join("\n"));

// GitHub meldt nieuwe issues, pull requests en releases in 🔧｜github, via een
// webhook. De webhook-URL is geheim en gaat rechtstreeks naar GitHub.
const hooks = await api("GET", `/channels/${github.id}/webhooks`);
const hook = hooks.find((h) => h.name === "GitHub") ?? await api("POST", `/channels/${github.id}/webhooks`, { name: "GitHub" });
if (process.env.GH_HOOK_OUT) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(process.env.GH_HOOK_OUT, `https://discord.com/api/webhooks/${hook.id}/${hook.token}/github`, { mode: 0o600 });
  log("webhook-URL weggeschreven");
}

// Een uitnodiging die niet verloopt, voor op de site.
const inv = (await api("GET", `/guilds/${G}/invites`)).find((i) => i.max_age === 0 && i.channel?.id === welcome.id)
  ?? await api("POST", `/channels/${welcome.id}/invites`, { max_age: 0, max_uses: 0, unique: false });
log("uitnodiging:", `https://discord.gg/${inv.code}`);
