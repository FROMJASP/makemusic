// Leesbare tekst op een kleur: donker op licht, wit op donker (relatieve
// luminantie zoals WCAG), zodat ook een eigen spoorkleur leesbaar blijft.

export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#111";
  const n = parseInt(m[1], 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  // Het punt waar zwart en wit even veel contrast geven.
  return l > 0.179 ? "#111" : "#fff";
}
