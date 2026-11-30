// Menu's, rechtsklikmenu's, kleurkiezers en zwevende vensters openen nooit
// buiten beeld, waar de panelen ook staan: zodra er zo'n element verschijnt (of
// het venster kleiner wordt) schuift het terug tot binnen de randen.

const SELECTOR = ".drop, .ctxmenu, .colorpick, .win, .fxwin, .chedit, .selmenu";
const MARGIN = 8;

function fit(el: HTMLElement) {
  el.style.translate = "";
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  let dx = 0;
  let dy = 0;
  if (r.right > w - MARGIN) dx = w - MARGIN - r.right;
  if (r.left + dx < MARGIN) dx = MARGIN - r.left;
  if (r.bottom > h - MARGIN) dy = h - MARGIN - r.bottom;
  if (r.top + dy < MARGIN) dy = MARGIN - r.top;
  if (dx || dy) el.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
}

export function installKeepInView(): () => void {
  const check = (node: Node) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(SELECTOR)) fit(node);
    node.querySelectorAll<HTMLElement>(SELECTOR).forEach(fit);
  };
  // Na de tekening meten, dan pas schuiven.
  const mo = new MutationObserver((list) => {
    const added = list.flatMap((m) => [...m.addedNodes]);
    if (added.length) requestAnimationFrame(() => added.forEach(check));
  });
  mo.observe(document.body, { childList: true, subtree: true });
  const onResize = () => document.querySelectorAll<HTMLElement>(SELECTOR).forEach(fit);
  window.addEventListener("resize", onResize);
  return () => {
    mo.disconnect();
    window.removeEventListener("resize", onResize);
  };
}
