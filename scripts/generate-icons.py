#!/usr/bin/env python3
"""Generate RakshaVaani PWA icons locally (no external assets/CDN).
Dev-only tool; requires Pillow. Brand mark: maroon gradient, protective
outline, cream pause bars (pause before you pay), gold voice arcs (vaani).
Matches public/icon.svg."""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
os.makedirs(OUT, exist_ok=True)
RED, DARK, CREAM, GOLD = (153,27,27), (69,10,10), (255,250,243), (245,158,11)

def icon(size, maskable=False, rounded=True):
    s = size * 4
    img = Image.new("RGBA", (s, s), (0,0,0,0))
    d = ImageDraw.Draw(img)
    for y in range(s):
        t = y/s
        c = tuple(int(RED[i]*(1-t)+DARK[i]*t) for i in range(3))
        d.line([(0,y),(s,y)], fill=c+(255,))
    if rounded and not maskable:
        mask = Image.new("L",(s,s),0); md=ImageDraw.Draw(mask)
        md.rounded_rectangle([0,0,s-1,s-1], radius=int(s*0.22), fill=255)
        img.putalpha(mask); d=ImageDraw.Draw(img)
    k = 0.82 if maskable else 1.0  # keep mark inside maskable safe zone
    def X(v): return s/2 + (v-50)/100*s*k
    def Y(v): return s/2 + (v-50)/100*s*k
    # protective outline
    pts = [(X(50),Y(10)),(X(80),Y(20)),(X(80),Y(47))]
    import math
    for a in range(0, 181, 6):  # curved base right -> left
        t = math.radians(a)
        pts.append((X(50+30*math.cos(t)), Y(47+42*math.sin(t)*0.92)))
    pts += [(X(20),Y(47)),(X(20),Y(20))]
    d.line(pts+pts[:1], fill=CREAM+(255,), width=int(s*0.05*k), joint="curve")
    # pause bars
    for x0 in (39, 53):
        d.rounded_rectangle([X(x0),Y(34),X(x0+8),Y(65)], radius=int(s*0.035*k), fill=CREAM+(255,))
    # voice arcs
    d.arc([X(25),Y(32),X(43),Y(68)], 90, 270, fill=GOLD+(255,), width=int(s*0.04*k))
    d.arc([X(57),Y(32),X(75),Y(68)], -90, 90, fill=GOLD+(255,), width=int(s*0.04*k))
    return img.resize((size,size), Image.LANCZOS)

for name, size, kw in [("icon-192.png",192,{}),("icon-512.png",512,{}),
                       ("icon-maskable-512.png",512,{"maskable":True}),
                       ("apple-touch-icon.png",180,{"rounded":False})]:
    icon(size, **kw).save(os.path.join(OUT,name), optimize=True)
    print(name, size)
