#!/usr/bin/env python3
"""Generate RakshaVaani PWA icons locally (no external assets/CDN).
Dev-only tool; requires Pillow. Design: deep-red rounded square, cream
disc, two pause bars (pause before you pay) with voice arcs (vaani)."""
from PIL import Image, ImageDraw
import math, os
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)
RED, DARK, CREAM, GOLD = (127,29,29), (69,10,10), (255,250,243), (245,158,11)

def icon(size, maskable=False, rounded=True):
    s = size * 4  # supersample
    img = Image.new("RGBA", (s, s), (0,0,0,0))
    d = ImageDraw.Draw(img)
    pad = int(s*0.10) if maskable else 0
    # vertical gradient background
    for y in range(s):
        t = y/s
        c = tuple(int(RED[i]*(1-t)+DARK[i]*t) for i in range(3))
        d.line([(0,y),(s,y)], fill=c+(255,))
    if rounded and not maskable:
        mask = Image.new("L",(s,s),0); md=ImageDraw.Draw(mask)
        md.rounded_rectangle([0,0,s-1,s-1], radius=int(s*0.20), fill=255)
        img.putalpha(mask); d=ImageDraw.Draw(img)
    cx, cy = s//2, s//2
    r = int(s*(0.30 if maskable else 0.34))
    d.ellipse([cx-r,cy-r,cx+r,cy+r], fill=CREAM+(255,))
    # pause bars
    bw, bh, gap = int(r*0.30), int(r*1.05), int(r*0.22)
    for x0 in (cx-gap-bw, cx+gap):
        d.rounded_rectangle([x0,cy-bh//2,x0+bw,cy+bh//2], radius=bw//2, fill=RED+(255,))
    # gold voice arcs either side of disc
    for rr, w in ((r+int(s*0.045), int(s*0.022)), (r+int(s*0.095), int(s*0.022))):
        for a0,a1 in ((-42,42),(138,222)):
            d.arc([cx-rr,cy-rr,cx+rr,cy+rr], a0, a1, fill=GOLD+(255,), width=w)
    return img.resize((size,size), Image.LANCZOS)

for name, size, kw in [("icon-192.png",192,{}),("icon-512.png",512,{}),
                       ("icon-maskable-512.png",512,{"maskable":True}),
                       ("apple-touch-icon.png",180,{"rounded":False})]:
    icon(size, **kw).save(os.path.join(OUT,name), optimize=True)
    print(name, size)
