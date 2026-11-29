// Mail versturen via Resend (domein ohmydaw.com, regio eu-west-1). Alleen de
// REST-API, geen bibliotheek. Zonder RESEND_API_KEY (lokaal) gaat er niets weg
// en staat de mail in de serverlog, zodat je de link toch kunt volgen.

import "server-only";

export const MAIL_FROM = "OhMyDAW <noreply@ohmydaw.com>";
export const MAIL_REPLY_TO = "contact@ohmydaw.com";

export async function sendMail(m: { to: string; subject: string; text: string; html: string }): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV !== "production") console.log(`[mail, niet verstuurd]\n${m.subject}\n${m.text}`);
    return false;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: MAIL_FROM, reply_to: MAIL_REPLY_TO, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    cache: "no-store",
  });
  if (!r.ok) console.error("mail mislukt", r.status, (await r.text()).slice(0, 300));
  return r.ok;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Een eenvoudige mail in de kleuren van de app: een kop, wat zinnen en één knop. */
export function simpleMail(o: { heading: string; lines: string[]; button: string; url: string; footer: string }) {
  const html = `<!doctype html><html><body style="margin:0;background:#1c1c1e;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#e6e6e8">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#2d2d2f;border:1px solid #141415;border-radius:8px">
<tr><td style="padding:28px 28px 8px;font-size:15px;font-weight:400">OhMy<span style="font-weight:800">DAW</span></td></tr>
<tr><td style="padding:8px 28px 0;font-size:20px;font-weight:700">${esc(o.heading)}</td></tr>
${o.lines.map((l) => `<tr><td style="padding:12px 28px 0;font-size:14px;line-height:1.55;color:#c8c8cc">${esc(l)}</td></tr>`).join("")}
<tr><td style="padding:22px 28px"><a href="${esc(o.url)}" style="display:inline-block;background:#3d6fd1;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:5px">${esc(o.button)}</a></td></tr>
<tr><td style="padding:0 28px 24px;font-size:12px;color:#8e8e93">${esc(o.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [o.heading, "", ...o.lines, "", `${o.button}: ${o.url}`, "", o.footer].join("\n");
  return { html, text };
}
