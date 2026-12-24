"""Paints the fir boughs the trees are made of (textures/boughs.webp): four boughs, 2 by 2, each with its root at the bottom and its tip at the top.

The needles are photographs: the twigs of "Fir Tree 01" by Rob Tuytel and Rico Cilliers (Poly Haven, CC0, https://polyhaven.com/a/fir_tree_01).
Put these two files of it, 2K JPG, in a folder:  fir_tree_01_twig_diff.jpg  fir_tree_01_twig_alpha.jpg

  python tools/trees/boughs.py THAT_FOLDER          (needs Pillow, numpy and scipy)
"""
import math, random, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import label

SRC, OUT = Path(sys.argv[1]), Path(__file__).resolve().parents[2] / 'textures' / 'boughs.webp'
CELL, BIG = 1024, 2048                                    # painted at twice the size, then made smaller
K = 2048 / 600
# the twigs on the photo: left, top, right, bottom, and where the root is (measured on a 600 pixel wide copy)
TWIGS = [(110, 22, 260, 190, 184), (388, 20, 566, 224, 487), (180, 238, 390, 468, 290), (380, 270, 576, 500, 474), (294, 152, 380, 240, 325)]


def load():
    rgb = Image.open(SRC / 'fir_tree_01_twig_diff.jpg').convert('RGB'); a = Image.open(SRC / 'fir_tree_01_twig_alpha.jpg').convert('L')
    out = []
    for x0, y0, x1, y1, rx in TWIGS:
        box = [round(v * K) for v in (x0, y0, x1, y1)]; t = rgb.crop(box); m = np.asarray(a.crop(box)); lab, k = label(np.asarray(Image.fromarray(m).filter(ImageFilter.MaxFilter(5))) > 60)
        t.putalpha(Image.fromarray(np.where(lab == 1 + np.argmax(np.bincount(lab.ravel())[1:]), m, 0).astype(np.uint8)))      # (only the twig itself, not the ends of its neighbours)
        w, h = t.size; r = round((rx - x0) * K); half = max(r, w - r)            # the root in the middle of the bottom edge
        c = Image.new('RGBA', (2 * half, 2 * h), (70, 90, 45, 0)); c.paste(t, (half - r, 0)); out.append(c)
    return out


def shade(im, k, warm=0.0):
    r, g, b, a = im.split()
    return Image.merge('RGBA', (r.point(lambda v: min(255, int(v * k * (1 + warm)))), g.point(lambda v: min(255, int(v * k))), b.point(lambda v: min(255, int(v * k * (1 - warm)))), a))


def bough(twigs, seed, spread, fullness):
    rnd = random.Random(seed); im = Image.new('RGBA', (BIG, BIG), (58, 78, 40, 0)); d = ImageDraw.Draw(im)
    bend = rnd.uniform(-1, 1) * 70

    def stem(t): return BIG / 2 + bend * math.sin(t * math.pi) , BIG * (0.985 - 0.86 * t)

    def twig(x, y, ang, size, light, warm):                                       # ang: 0 = straight up, clockwise
        t = rnd.choice(twigs); s = size / (t.size[1] / 2); t = t.resize((max(1, round(t.size[0] * s)), max(1, round(t.size[1] * s))), Image.LANCZOS)
        if rnd.random() < 0.5: t = t.transpose(Image.FLIP_LEFT_RIGHT)
        t = shade(t, light, warm).rotate(-math.degrees(ang), Image.BICUBIC, expand=True)
        im.alpha_composite(t, (max(0, min(BIG - 1, round(x - t.size[0] / 2))), max(0, min(BIG - 1, round(y - t.size[1] / 2))))) if x - t.size[0] / 2 > 0 and y - t.size[1] / 2 > 0 else None

    branches = []
    n = 11
    for i in range(n):
        for side in (-1, 1):
            t = 0.04 + 0.90 * (i + 0.5 * (side > 0) + rnd.uniform(-0.2, 0.2)) / n
            env = min(1, 0.45 + t * 2.6) * (1 - t) ** 0.72                          # how long the side branches are along the bough
            branches.append((t, side, spread * env * rnd.uniform(0.8, 1.12) * BIG, math.radians(rnd.uniform(48, 62) - 18 * t)))
    for layer, (lit, count) in enumerate([(0.40, 1.0), (0.80, 1.0), (1.18, 0.6)]):   # deep shade first, sunlit twigs last
        for t, side, length, ang in sorted(branches, key=lambda b: b[0]) if layer else branches:
            x0, y0 = stem(t); ex, ey = x0 + side * math.sin(ang) * length, y0 - math.cos(ang) * length
            if layer < 2: d.line([(x0, y0), (ex, ey)], fill=(62, 47, 32, 255) if layer else (32, 26, 18, 255), width=9 - 3 * layer)
            k = max(2, round(length / 175 * fullness))
            for j in range(k + 1):
                if rnd.random() > count: continue
                f = (j + rnd.uniform(-0.2, 0.2)) / k; f = max(0.05, min(1, f)); fork = (rnd.choice((-1, 1)) * rnd.uniform(0.25, 0.8)) if f < 0.93 else 0
                twig(x0 + (ex - x0) * f, y0 + (ey - y0) * f, side * ang + fork - side * 0.15 * f, rnd.uniform(330, 450) * (1 - 0.3 * t), lit * rnd.uniform(0.84, 1.16), rnd.uniform(-0.05, 0.10))
        pts = [stem(i / 20) for i in range(21)]
        if layer < 2: d.line(pts, fill=(66, 50, 34, 255), width=20 - 6 * layer)
        for i in range(11):
            t = 0.06 + 0.94 * i / 10; x, y = stem(t); twig(x, y, rnd.uniform(-0.45, 0.45) * (1 - t), rnd.uniform(300, 400) * (1 - 0.3 * t), lit * rnd.uniform(0.86, 1.14), rnd.uniform(-0.05, 0.1)) if rnd.random() < count else None
    return im.resize((CELL, CELL), Image.LANCZOS)


def bleed(im):
    """Spreads the needles' color into the empty parts, so no dark or pale rim shows where the picture is made smaller."""
    a = np.asarray(im).astype(np.float32); rgb, al = a[..., :3], a[..., 3:] / 255; acc, w = rgb * al, al.copy()
    for r in (2, 6, 18, 60):
        f = lambda p: np.asarray(Image.fromarray(np.clip(p, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32)
        c, k = f(rgb * al), f(np.repeat(al, 3, 2) * 255) / 255; acc += c * 0.02 ** (r / 18); w = w + k[..., :1] * 0.02 ** (r / 18)
    out = np.where(al > 0.98, rgb, acc / np.maximum(w, 1e-4)); return Image.fromarray(np.dstack([np.clip(out, 0, 255), a[..., 3]]).astype(np.uint8), 'RGBA')


twigs = load(); sheet = Image.new('RGBA', (CELL * 2, CELL * 2), (58, 78, 40, 0))
for i, (seed, spread, full) in enumerate([(3, 0.47, 1.0), (11, 0.42, 1.1), (23, 0.50, 0.9), (42, 0.36, 1.15)]):
    sheet.paste(bough(twigs, seed, spread, full), (i % 2 * CELL, i // 2 * CELL))
sheet = bleed(sheet); sheet.save(OUT, quality=72, method=6, exact=True, alpha_quality=80)
a = np.asarray(sheet); m = a[..., 3] > 128; print(OUT, OUT.stat().st_size, 'average color', (a[m][:, :3].mean(0) / 255).round(3), 'covered', m.mean().round(3))
