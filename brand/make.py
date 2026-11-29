# Het OMD-logo van OhMyDAW: drie letters uit ledsegmenten, zoals een meter.
# Elke rij een kleur: onder groen, dan geel, boven oranje en rood. Gerekend uit
# een raster, zodat het op elk formaat scherp is. Draai: python3 make.py
O = [".#####.","##...##","##...##","##...##","##...##","##...##","##...##","##...##",".#####."]
M = ["##...##","###.###","#######","##.#.##","##...##","##...##","##...##","##...##","##...##"]
D = ["######.","##...##","##...##","##...##","##...##","##...##","##...##","##...##","######."]
ROW = ["#ff4b3e","#ff4b3e","#ff7a3c","#f5c542","#f5c542","#5fe08a","#5fe08a","#5fe08a","#5fe08a"]
W, H, GAPC = 7, 9, 1.4  # kolommen per letter, rijen, ruimte tussen letters in kolommen
COLS = 3 * W + 2 * GAPC

def mark(x0, y0, col, row, seg=0.7):
    out = []
    for li, L in enumerate([O, M, D]):
        lx = x0 + li * (W + GAPC) * col
        for r, line in enumerate(L):
            y = y0 + r * row + row * (1 - seg) / 2
            h = row * seg
            c = 0
            while c < W:
                if line[c] != "#":
                    c += 1
                    continue
                e = c
                while e + 1 < W and line[e + 1] == "#":
                    e += 1
                x = lx + c * col + col * 0.06
                w = (e - c + 1) * col - col * 0.12
                out.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="{h*0.3:.2f}" fill="{ROW[r]}"/>')
                c = e + 1
    return "\n  ".join(out)

def icon(size, bg=True, fill=0.78):
    col = size * fill / COLS
    row = col * 0.95
    x0 = (size - COLS * col) / 2
    y0 = (size - H * row) / 2
    back = f'<rect width="{size}" height="{size}" rx="{size*0.225:.1f}" fill="#141416"/>\n  ' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">\n  {back}{mark(x0, y0, col, row)}\n</svg>\n'

open("icon.svg", "w").write(icon(512))
open("mark.svg", "w").write(icon(512, bg=False, fill=0.96))
col = 10
row = col * 0.95
open("omd.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {COLS*col:.1f} {H*row:.1f}" width="{COLS*col:.1f}" height="{H*row:.1f}">\n  {mark(0, 0, col, row)}\n</svg>\n')
