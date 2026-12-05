// Gedeelde workspaces tegen een echte server en database (docs/workspace-share.md). Niet in run.mjs: die draait
// tegen de statische build zonder database. Draaien: een server met de mini-DB (bv. `next dev -p 4041`), dan
//   BASE=http://localhost:4041 node tests/e2e/workspaceshare-api.mjs
// Maakt twee testaccounts met een sessie (direct in de database, via DATABASE_URL uit .env.local) en ruimt ze op.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

const BASE = process.env.BASE ?? "http://localhost:4041";
const url = process.env.DATABASE_URL ?? readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.*)$/m)?.[1];
const sql = postgres(url, { max: 2 });

let failures = 0;
function check(name, ok, info = "") {
  if (!ok) {
    failures++;
    console.log(`FOUT  ${name} ${info}`);
  } else console.log(`ok    ${name}`);
}

async function account(name, role = "") {
  const id = randomUUID();
  await sql`insert into users (id, email, name, role) values (${id}, ${`wsshare-${id}@test.invalid`}, ${name}, ${role})`;
  const token = randomBytes(32).toString("base64url");
  await sql`insert into sessions (id, user_id, expires_at) values (${createHash("sha256").update(token).digest("hex")}, ${id}, now() + interval '1 hour')`;
  return { id, token };
}
const call = (path, { token, method = "GET", body, raw, type = "application/json" } = {}) =>
  fetch(BASE + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined || raw ? { "content-type": type } : {}) },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

const a = await account("Alice <b>bold</b>");
const b = await account("bob@example.com");
const admin = await account("Beheer", "admin");
const other = await account("Carol");
try {
  const layout = { v: 1, left: ["inspector"], right: ["tracks", "panel"], headers: "left", toolbar: { place: "bottom", hide: [] } };
  const data = {
    workspace: { layout, studio: { rulers: { bars: true, minsec: false }, grid: 1, click: true }, capture: { seconds: 600, visible: true } },
    keys: { template: "protools", bindings: { play: ["Space"] } },
  };

  // ---- delen
  check("delen zonder account: 401", (await call("/api/shared-workspaces", { method: "POST", body: { name: "x", data } })).status === 401);
  const shared = await call("/api/shared-workspaces", { token: a.token, method: "POST", body: { name: "<script>alert(1)</script>Pro Tools-ish", about: "zie [hier](http://evil.example)", looksLike: "protools", data: { ...data, evil: "<script>" } } });
  check("delen met account", shared.status === 200 && shared.json?.id, JSON.stringify(shared));
  const id = shared.json?.id;
  const row = (await sql`select name, about, data from shared_workspaces where id = ${id}`)[0];
  check("naam zonder tags", row?.name === "alert(1)Pro Tools-ish", row?.name);
  check("uitleg zonder link", row?.about === "zie hier", row?.about);
  check("onbekend veld niet bewaard", row && !("evil" in row.data), JSON.stringify(row?.data).slice(0, 80));
  check("onbekend paneel nooit bewaard", JSON.stringify(row?.data).includes("<") === false);

  // ---- weigeren
  check("geen workspace: 400", (await call("/api/shared-workspaces", { token: a.token, method: "POST", body: { name: "x", data: "<script>" } })).status === 400);
  check("lege naam: 400", (await call("/api/shared-workspaces", { token: a.token, method: "POST", body: { name: "<b></b>", data } })).status === 400);
  check("formulier in plaats van JSON: 400", (await call("/api/shared-workspaces", { token: a.token, method: "POST", raw: "name=x", type: "application/x-www-form-urlencoded" })).status === 400);
  const big = "x".repeat(300 * 1024);
  check("verzoek van 300 KB: 400", (await call("/api/shared-workspaces", { token: a.token, method: "POST", body: { name: "groot", data: { ...data, pad: big } } })).status === 400);
  const many = { ...data, keys: { template: "makemusic", bindings: Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`c${i}`, ["A"]])) } };
  const r2 = await call("/api/shared-workspaces", { token: a.token, method: "POST", body: { name: "veel onzin", data: many } });
  check("onbekende commando's vallen weg", r2.status === 200, JSON.stringify(r2.json));
  if (r2.json?.id) await call(`/api/shared-workspaces/${r2.json.id}`, { token: a.token, method: "DELETE" });

  // ---- galerij
  const g = await call("/api/shared-workspaces?sort=new&like=protools", { token: b.token });
  const item = g.json?.items?.find((x) => x.id === id);
  check("in de galerij", !!item);
  check("geen data in de galerij", item && !("data" in item));
  check("geen e-mail van de maker", item && !JSON.stringify(g.json).includes("@test.invalid"));
  check("weergavenaam zonder tags", item?.author === "Alice bold", item?.author);
  check("galerij zonder account mag", (await call("/api/shared-workspaces")).status === 200);
  check("rommel in de cursor wordt genegeerd", (await call("/api/shared-workspaces?cursor=1_x';drop table users;--")).status === 200);

  // ---- stemmen: twee keer is één
  check("stemmen zonder account: 401", (await call(`/api/shared-workspaces/${id}/vote`, { method: "POST", body: { on: true } })).status === 401);
  await call(`/api/shared-workspaces/${id}/vote`, { token: b.token, method: "POST", body: { on: true } });
  const v2 = await call(`/api/shared-workspaces/${id}/vote`, { token: b.token, method: "POST", body: { on: true } });
  check("twee keer stemmen telt één", v2.json?.votes === 1, JSON.stringify(v2.json));
  const parallel = await Promise.all(Array.from({ length: 5 }, () => call(`/api/shared-workspaces/${id}/vote`, { token: a.token, method: "POST", body: { on: true } })));
  check("vijf tegelijk telt één", Math.max(...parallel.map((p) => p.json?.votes ?? 0)) === 2, JSON.stringify(parallel.map((p) => p.json)));
  const back = await call(`/api/shared-workspaces/${id}/vote`, { token: a.token, method: "POST", body: { on: false } });
  check("stem terugnemen", back.json?.votes === 1, JSON.stringify(back.json));

  // ---- reacties
  const c = await call(`/api/shared-workspaces/${id}/comments`, { token: b.token, method: "POST", body: { body: 'Mooi! <img src=x onerror="alert(1)"> [klik](javascript:alert(1)) https://spam.example' } });
  check("reactie als platte tekst", c.json?.body === "Mooi! klik [link]", JSON.stringify(c.json));
  check("reactie zonder account: 401", (await call(`/api/shared-workspaces/${id}/comments`, { method: "POST", body: { body: "hoi" } })).status === 401);
  check("lege reactie: 400", (await call(`/api/shared-workspaces/${id}/comments`, { token: b.token, method: "POST", body: { body: "<p></p>" } })).status === 400);
  const long = await call(`/api/shared-workspaces/${id}/comments`, { token: b.token, method: "POST", body: { body: "a".repeat(2000) } });
  check("lange reactie ingekort tot 500", long.json?.body?.length === 500);
  const detail = await call(`/api/shared-workspaces/${id}`, { token: b.token });
  check("detail met data en reacties", detail.json?.data?.keys?.template === "protools" && detail.json?.comments?.length === 2 && detail.json?.comments?.[0]?.author === "Someone", JSON.stringify(detail.json?.comments?.[0]));
  check("teller reacties", (await sql`select comments from shared_workspaces where id = ${id}`)[0].comments === 2);
  check("een ander kan een reactie niet weghalen", (await call(`/api/shared-workspaces/${id}/comments/${c.json.id}`, { token: other.token, method: "DELETE" })).status === 404);
  const del = await call(`/api/shared-workspaces/${id}/comments/${long.json.id}`, { token: a.token, method: "DELETE" });
  check("maker van de workspace haalt een reactie weg", del.status === 200);

  // ---- melden en verbergen
  const rep = await call(`/api/shared-workspaces/${id}/report`, { token: b.token, method: "POST", body: { reason: "<b>spam</b>" } });
  await call(`/api/shared-workspaces/${id}/report`, { token: b.token, method: "POST", body: { reason: "nog eens" } });
  const rc = (await sql`select reports from shared_workspaces where id = ${id}`)[0];
  check("melden telt één per gebruiker", rep.status === 200 && rc.reports === 1, JSON.stringify(rc));
  check("melding van een reactie", (await call(`/api/shared-workspaces/${id}/report`, { token: a.token, method: "POST", body: { commentId: c.json.id } })).status === 200);
  check("verbergen door een ander: 403", (await call(`/api/shared-workspaces/${id}`, { token: b.token, method: "PATCH", body: { hidden: true } })).status === 403);
  check("verbergen door de maker", (await call(`/api/shared-workspaces/${id}`, { token: a.token, method: "PATCH", body: { hidden: true } })).status === 200);
  const g2 = await call("/api/shared-workspaces?sort=new", { token: b.token });
  check("verborgen staat niet in de galerij", !g2.json?.items?.some((x) => x.id === id));
  check("verborgen kan een ander niet openen", (await call(`/api/shared-workspaces/${id}`, { token: b.token })).status === 404);
  check("de maker ziet hem in Mine", (await call("/api/shared-workspaces/mine", { token: a.token })).json?.items?.some((x) => x.id === id && x.hidden));
  await call(`/api/shared-workspaces/${id}`, { token: a.token, method: "PATCH", body: { hidden: false } });

  // ---- beheer
  check("meldingen alleen voor beheer", (await call("/api/shared-workspaces/reports", { token: b.token })).status === 403);
  const reps = await call("/api/shared-workspaces/reports", { token: admin.token });
  check("beheer ziet meldingen", reps.json?.items?.some((x) => x.workspaceId === id && x.reason === "spam"), JSON.stringify(reps.json?.items?.[0]));
  check("beheer haalt weg", (await call(`/api/shared-workspaces/${id}`, { token: admin.token, method: "PATCH", body: { removed: true } })).status === 200);
  check("weggehaald niet meer te openen", (await call(`/api/shared-workspaces/${id}`, { token: a.token })).status === 404);
  check("beheer verwijdert", (await call(`/api/shared-workspaces/${id}`, { token: admin.token, method: "DELETE" })).status === 200);
  const left = await sql`select count(*)::int as n from shared_workspace_votes where workspace_id = ${id}`;
  check("stemmen gaan mee", left[0].n === 0);

  // ---- limiet
  const ids = [];
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const r = await call("/api/shared-workspaces", { token: b.token, method: "POST", body: { name: `n${i}`, data } });
    if (r.status === 429) limited = true;
    else if (r.json?.id) ids.push(r.json.id);
  }
  check("hoogstens 10 per dag", limited && ids.length === 10, `${ids.length}`);
} finally {
  await sql`delete from users where id in (${a.id}, ${b.id}, ${admin.id}, ${other.id})`;
  await sql.end();
}
if (failures) {
  console.log(`\n${failures} controle(s) fout`);
  process.exit(1);
}
console.log("\nGedeelde workspaces (API): alles klopt");
