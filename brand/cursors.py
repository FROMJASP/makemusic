# De muizen van OhMyDAW (Setup > Preferences > For nerds). Draai: python3 cursors.py
# Schrijft public/cursors/<set>/<soort>.svg. Wit met een donkere rand zodat ze
# op elke ondergrond leesbaar zijn, het accent in de kleuren van de meter.
import os
INK, PAPER, GREEN, YELLOW, RED = "#0b0c0e", "#f2f6f8", "#5fe08a", "#f5c542", "#ff4b3e"
ARROW = "M3 2 L19.5 14.5 L11.6 16.2 L8.6 26.5 L5.4 24.6 L4.8 15.6 Z"
def svg(body, size=32):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 32 32">{body}</svg>\n'
def arrow(accent, side):
    tip = "M11.6 16.2 L8.6 26.5 L6.6 25.6 Z" if side == "in" else "M11.6 16.2 L8.6 26.5 L5.4 24.6 Z"
    return (f'<path d="{ARROW}" fill="{INK}" stroke="{INK}" stroke-width="2.4" stroke-linejoin="miter"/>'
            f'<path d="{ARROW}" fill="{PAPER}"/><path d="{tip}" fill="{accent}"/>')
def hand(closed, accent):
    if closed:
        rects = [(7.5,13,17,11,4),(7.8,10.4,4,7,2),(12.1,9.6,4,7,2),(16.4,9.6,4,7,2),(20.6,10.4,4,7,2),(4.6,14.6,9.5,4.2,2.1)]
    else:
        rects = [(8,12,17,12,4),(8,6.4,3.8,11,1.9),(12.4,3.6,3.8,13,1.9),(16.8,4.4,3.8,13,1.9),(21.2,7,3.8,11,1.9),(3.4,14.2,10,4,2)]
    r = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"/>' for x,y,w,h,rx in rects)
    return (f'<g fill="{INK}" stroke="{INK}" stroke-width="2.6" stroke-linejoin="round">{r}</g><g fill="{PAPER}">{r}</g>'
            f'<path d="M9.5 26.8H23.5" stroke="{INK}" stroke-width="4"/><path d="M9.5 26.8H23.5" stroke="{accent}" stroke-width="2"/>')
TEXT = f'<path d="M12 6.5h8M12 25.5h8M16 6.5v19" stroke="{INK}" stroke-width="3.4" fill="none"/><path d="M12 6.5h8M12 25.5h8M16 6.5v19" stroke="{PAPER}" stroke-width="1.2" fill="none"/>'
def cross(dot):
    d = "M16 3v9M16 20v9M3 16h9M20 16h9"
    c = f'<circle cx="16" cy="16" r="2.4" fill="{INK}"/><circle cx="16" cy="16" r="1.5" fill="{GREEN}"/>' if dot else f'<circle cx="16" cy="16" r="1.4" fill="{INK}"/><circle cx="16" cy="16" r=".6" fill="{PAPER}"/>'
    return f'<path d="{d}" stroke="{INK}" stroke-width="3.4"/><path d="{d}" stroke="{PAPER}" stroke-width="1.4"/>{c}'
def fader(accent):
    # Een faderkap van boven: ribbels en een lijn waar de waarde staat.
    return (f'<rect x="8" y="5" width="16" height="22" rx="2.5" fill="{INK}"/>'
            f'<rect x="9.3" y="6.3" width="13.4" height="19.4" rx="1.6" fill="#c9cdd2"/>'
            f'<rect x="9.3" y="6.3" width="13.4" height="9" rx="1.6" fill="{PAPER}"/>'
            f'<path d="M11 10h10M11 21.5h10" stroke="{INK}" stroke-width=".8" opacity=".35"/>'
            f'<path d="M8 16h16" stroke="{INK}" stroke-width="3"/><path d="M9.3 16h13.4" stroke="{accent}" stroke-width="1.4"/>')
SETS = {
    "ohmydaw": {"default": arrow(GREEN, "in"), "pointer": arrow(GREEN, "out"), "grab": hand(False, GREEN), "grabbing": hand(True, GREEN), "text": TEXT},
}
# Gereedschap op een region (Smart Tool): los van de gekozen set, want het systeem
# heeft geen muis voor een fade of clipvolume.
TOOLS = {
    "fadein": f'<path d="M4 26 L26 6 L26 26 Z" fill="{INK}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/><path d="M4 26 L26 6 L26 26 Z" fill="{PAPER}"/><path d="M4 26 L26 6" stroke="{GREEN}" stroke-width="2"/>',
    "fadeout": f'<path d="M6 6 L28 26 L6 26 Z" fill="{INK}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/><path d="M6 6 L28 26 L6 26 Z" fill="{PAPER}"/><path d="M6 6 L28 26" stroke="{GREEN}" stroke-width="2"/>',
    "gain": f'<path d="M16 3 L22 10 H18 V22 H22 L16 29 L10 22 H14 V10 H10 Z" fill="{PAPER}" stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 16 H28" stroke="{INK}" stroke-width="3.4"/><path d="M4 16 H28" stroke="{YELLOW}" stroke-width="1.6"/>',
    "trimstart": f'<path d="M12 4 H8 V28 H12" fill="none" stroke="{INK}" stroke-width="5"/><path d="M12 4 H8 V28 H12" fill="none" stroke="{PAPER}" stroke-width="2.2"/><path d="M14 16 H27 M23 12 L27 16 L23 20" fill="none" stroke="{INK}" stroke-width="4"/><path d="M14 16 H27 M23 12 L27 16 L23 20" fill="none" stroke="{PAPER}" stroke-width="1.8"/>',
    "trimend": f'<path d="M20 4 H24 V28 H20" fill="none" stroke="{INK}" stroke-width="5"/><path d="M20 4 H24 V28 H20" fill="none" stroke="{PAPER}" stroke-width="2.2"/><path d="M18 16 H5 M9 12 L5 16 L9 20" fill="none" stroke="{INK}" stroke-width="4"/><path d="M18 16 H5 M9 12 L5 16 L9 20" fill="none" stroke="{PAPER}" stroke-width="1.8"/>',
    # Comp: een markeerstift, je kleurt maten van een take in je comp.
    "comp": f'<path d="M6 26 L4 28 L4 24 L18 10 L22 14 L8 28 Z" fill="{INK}" stroke="{INK}" stroke-width="2.6" stroke-linejoin="round"/><path d="M6 26 L4 28 L4 24 L18 10 L22 14 L8 28 Z" fill="{PAPER}"/><path d="M18 10 L21 7 L25 11 L22 14 Z" fill="{YELLOW}" stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 28 H14" stroke="{YELLOW}" stroke-width="2.2"/>',
}
root = os.path.join(os.path.dirname(__file__), "..", "public", "cursors")
os.makedirs(os.path.join(root, "tools"), exist_ok=True)
for name, body in TOOLS.items():
    open(os.path.join(root, "tools", f"{name}.svg"), "w").write(svg(body))
for name, kinds in SETS.items():
    os.makedirs(os.path.join(root, name), exist_ok=True)
    for kind, body in kinds.items():
        open(os.path.join(root, name, f"{kind}.svg"), "w").write(svg(body, 48 if name == "big" else 32))
print("ok")
