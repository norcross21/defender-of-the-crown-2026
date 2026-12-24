#!/usr/bin/env python3
"""Build the layered HD sprites from the game's own paintings.

  1. Cut figures with macOS Vision:   swiftc -O tools/cutout.swift -o /tmp/cutout
       /tmp/cutout art/hd/sherwood.jpg       WORK/robin 860,100,330,650 2
       /tmp/cutout art/hd/battle_charge.jpg  WORK/left  20,100,230,520 2
       /tmp/cutout art/hd/battle_charge.jpg  WORK/lead  180,130,820,560 2
       /tmp/cutout art/hd/battle_charge.jpg  WORK/third 850,150,330,430 2
       /tmp/cutout art/hd/hero_NAME.jpg      WORK/port_NAME 0,0,512,512 1   (x4)
  2. python3 tools/build_layered_sprites.py WORK     (needs pillow, numpy, opencv-python-headless)

Coordinates below are pixels in those cut-outs.
"""
import colorsys, os, sys
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

WORK = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HD = os.path.join(ROOT, 'art/hd')
OUT = os.path.join(HD, 'sprites')
rng = np.random.default_rng(7)

def load(n):
    a = Image.open(f'{WORK}/{n}_rgb.png').convert('RGB')
    a.putalpha(Image.open(f'{WORK}/{n}_m1.png').convert('L').resize(a.size))
    return np.array(a).astype(np.float32)
def img(a): return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')
def poly(shape, pts, feather=0):
    m = Image.new('L', (shape[1], shape[0]), 0)
    ImageDraw.Draw(m).polygon([tuple(p) for p in pts], fill=255)
    if feather: m = m.filter(ImageFilter.GaussianBlur(feather))
    return np.array(m).astype(np.float32) / 255
def masked(a, m):
    o = a.copy(); o[..., 3] *= m; return o
def save(a, name, scale=1.0, crop=None):
    im = a if isinstance(a, Image.Image) else img(a)
    if crop: im = im.crop(crop)
    if scale != 1: im = im.resize((round(im.width*scale), round(im.height*scale)), Image.LANCZOS)
    im.save(f'{OUT}/{name}.png', optimize=True); print(name, im.size)
    return im
def hsv(a):
    h = cv2.cvtColor((a[..., :3]/255).astype(np.float32), cv2.COLOR_RGB2HSV); return h[..., 0], h[..., 1], h[..., 2]
def recolor(a, hue_lo, hue_hi, target, sat=None, gain=1.0, min_sat=.16, region=None):
    """Shift one hue band to a target colour, keeping the brushwork's light and shade."""
    H, Sx, V = hsv(a)
    w = np.clip((Sx-min_sat)/.12, 0, 1)*np.clip((H-hue_lo)/8, 0, 1)*np.clip((hue_hi-H)/8, 0, 1)
    w = cv2.GaussianBlur(w.astype(np.float32), (0, 0), 1.2)
    if region is not None: w *= region
    th, ts, _ = colorsys.rgb_to_hsv(*[int(target[i:i+2], 16)/255 for i in (1, 3, 5)])
    n = np.dstack([np.full_like(H, th*360), np.clip(Sx*.35+(ts if sat is None else sat)*.65, 0, 1), np.clip(V*gain, 0, 1)]).astype(np.float32)
    rgb = cv2.cvtColor(n, cv2.COLOR_HSV2RGB)*255
    o = a.copy(); o[..., :3] = a[..., :3]*(1-w[..., None])+rgb*w[..., None]; return o

SKIRT = [(100,610), (404,610), (410,700), (430,800), (396,850), (90,850)]
def tunic(a, col, gain):
    a = recolor(a, 46, 170, col, gain=gain, min_sat=.12)
    return recolor(a, 33, 60, col, gain=gain, min_sat=.2, region=poly(a.shape, SKIRT, 6)*(1-poly(a.shape, [(196,640),(236,640),(240,770),(196,770)], 4)))

# ------------------------------------------------------------------ duellists
robin = load('robin'); sh = robin.shape
def pt(*v): return list(zip(v[::2], v[1::2]))
FOREARM = pt(388,470, 462,482, 474,520, 462,550, 428,574, 396,606, 376,604, 344,560, 372,520)
HAND = pt(278,602, 282,578, 298,574, 296,560, 312,560, 346,552, 372,566, 382,604, 366,628, 328,642, 312,636)
HILT = pt(258,522, 272,508, 296,512, 300,534, 312,558, 318,580, 300,588, 284,560, 264,544)
GUARD = pt(290,682, 300,664, 334,634, 392,596, 408,602, 404,614, 366,646, 336,668, 314,694, 300,696)
QUIVER = pt(80,170, 160,160, 168,235, 176,258, 150,275, 120,312, 80,300)
grown = lambda ps, k: cv2.dilate(poly(sh, ps), np.ones((k, k)))
removed = np.maximum.reduce([grown(FOREARM, 9), grown(HAND, 9), grown(HILT, 9), grown(GUARD, 7)])
base = robin.copy()
base[..., 3] *= 1-cv2.GaussianBlur(grown(QUIVER, 3), (0, 0), 1.5)*poly(sh, pt(0,0, 200,0, 178,262, 138,300, 60,330))
# what was hidden behind the sword arm: tunic up to the figure's side, nothing beyond it
inside = poly(sh, pt(240,480, 392,480, 398,560, 402,600, 410,700, 240,720))
fill = cv2.inpaint(np.clip(base[..., :3], 0, 255).astype(np.uint8), ((removed > .1)*255).astype(np.uint8), 7, cv2.INPAINT_TELEA).astype(np.float32)
tex = cv2.resize(base[700:790, 255:340, :3], (180, 260)); hp = tex-cv2.GaussianBlur(tex, (0, 0), 14)
fill[480:740, 250:430] += hp
belt = cv2.resize(base[534:580, 236:262, :3], (130, 46)); yy = np.linspace(0, 1, 46)
bm = (np.clip(yy*8, 0, 1)*np.clip((1-yy)*8, 0, 1))[:, None, None]
fill[534:580, 262:392] = fill[534:580, 262:392]*(1-bm)+belt*bm
k = cv2.GaussianBlur((removed > .1).astype(np.float32), (0, 0), 1.5)[..., None]
torso = base.copy(); torso[..., :3] = base[..., :3]*(1-k)+fill*k
torso[..., 3] = np.where(removed > .1, 255*cv2.GaussianBlur(inside, (0, 0), 1.5), base[..., 3])
# keep the painted elbow whole (the moving forearm overlaps it) and drop the orphaned pouch
sl = poly(sh, pt(392,380, 500,380, 500,520, 462,546, 420,540, 394,520, 386,480), 1.5)[..., None]
torso = torso*(1-sl)+robin*sl
torso[..., 3] *= 1-poly(sh, pt(404,556, 470,548, 470,690, 416,690, 402,640), 1.2)
HEM = pt(60,0, 520,0, 520,560, 660,1000, 640,1060, 580,1040, 440,800, 396,826, 330,836, 262,846, 236,850, 165,846, 118,822, 90,800, 40,790, 40,300)
torso = masked(torso, poly(sh, HEM, .8))
legL = masked(robin, poly(sh, pt(118,770, 262,770, 256,860, 262,1020, 250,1300, 50,1300, 50,1100, 120,1000), .8))
legR = masked(robin, poly(sh, pt(262,770, 398,770, 400,850, 440,1000, 430,1300, 300,1300, 300,1050, 276,900), .8))
for leg in (legL, legR):   # legs run up under the tunic so a stride never shows a gap
    leg[770:830, :, :3] *= .55
CHIN = (218, 232)

def add_head(body, src, pts, eye, scale, anchor=(214, 166), feather=2.0, tone=1.0):
    h = masked(src, poly(src.shape, pts, feather)); h[..., :3] *= tone
    im = img(h); im = im.resize((round(im.width*scale), round(im.height*scale)), Image.LANCZOS)
    neck = body.copy(); neck[..., 3] *= 1-poly(sh, pt(130,0, 345,0, 340,215, 318,232, 270,262, 226,282, 188,252, 160,232, 140,160), 1.2)
    b = img(neck)
    collar = Image.new('RGBA', b.size, 0); ImageDraw.Draw(collar).polygon(pt(188,246, 282,240, 276,300, 222,312, 186,284), fill=(26,22,18,255))
    o = Image.new('RGBA', b.size, 0); o.alpha_composite(collar.filter(ImageFilter.GaussianBlur(3))); o.alpha_composite(b)
    x, y = round(anchor[0]-eye[0]*scale), round(anchor[1]-eye[1]*scale)
    layer = Image.new('RGBA', b.size, 0); layer.paste(im, (x, y), im)
    o.alpha_composite(layer); return np.array(o).astype(np.float32)
q = 1/.9375
P = lambda *v: [(x*q, y*q) for x, y in pt(*v)]
heads = {
 'wilfred': (P(130,20, 345,20, 350,275, 378,330, 330,402, 232,428, 140,392, 66,310, 136,250), (268*q,162*q), .56, '#2f5fae'),
 'cedric':  (P(120,20, 345,20, 338,215, 312,262, 284,318, 236,318, 186,276, 168,240, 128,236), (255*q,157*q), .60, '#a8701f'),
 'geoffrey':(P(110,20, 355,20, 358,282, 316,290, 296,330, 268,330, 176,262, 116,272), (269*q,155*q), .59, '#1f7a5c'),
 'wolfric': (P(125,20, 352,20, 352,196, 470,250, 480,300, 340,318, 250,330, 140,350, 46,360, 50,290, 134,236), (210*q,155*q), .60, '#2e6f8c'),
}
lead = load('lead')
helm1 = (pt(456,74, 575,74, 566,205, 550,238, 524,268, 470,262, 452,215), (536,150), 1.18)
helm2 = (pt(990,126, 1094,126, 1090,240, 1078,268, 1010,268, 984,240, 996,200), (1062,196), 1.34)
SC = .6; crop = (40, 20, 640, 1040)
stand_src = base.copy()
for n, (ps, eye, sc, col) in heads.items():
    g = lambda a: tunic(a, col, 1.22)
    port = load('port_'+n)
    save(add_head(g(torso), port, ps, eye, sc), f'duel_{n}', SC, crop)
    save(add_head(g(stand_src), port, ps, eye, sc), f'stand_{n}', SC, (40, 20, 640, 1270))
save(add_head(tunic(torso, '#8f1f1c', 1.15), lead, *helm1, tone=.92), 'duel_guard', SC, crop)
save(add_head(tunic(torso, '#4c2468', 1.1), lead, *helm2, tone=.92), 'duel_captain', SC, crop)
save(legL, 'duel_leg_back', SC, (40, 760, 280, 1270)); save(legR, 'duel_leg_front', SC, (240, 760, 460, 1270))
save(masked(robin, poly(sh, FOREARM, 1)), 'duel_forearm', SC, (330, 455, 490, 620))

# sword: the painted hand and hilt, plus a blade in the hilt's own direction (pommel -> guard)
hand = masked(robin, np.clip(poly(sh, HAND, 1)+poly(sh, HILT, 1)+poly(sh, GUARD, 1), 0, 1))
hand[..., 3] = np.where(poly(sh, FOREARM) > 0, hand[..., 3]*poly(sh, HAND, 1), hand[..., 3])
def blade(L=560, w0=25, w1=13):
    h, w = 60, L; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); u = xx/L; v = (yy-h/2)
    half = (w0+(w1-w0)*u)/2*np.where(u > .93, np.sqrt(np.clip((1-u)/.07, 0, 1)), 1)
    r = v/np.maximum(half, .1)
    lum = np.where(r < 0, 205-40*np.abs(r), 118+50*np.abs(r)); lum = np.where(np.abs(r) < .2, 96+18*r/.2, lum)
    n = cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), sigmaX=14, sigmaY=.9); lum = lum+n*46+14*np.sin(u*9)
    a = np.clip((half-np.abs(v))+.5, 0, 1)*255
    return np.dstack([lum*.93, lum*.97, lum*1.03, a]).astype(np.float32)
c = Image.new('RGBA', (1500, 1500), 0); c.paste(img(hand), (400, 200), img(hand))
b = Image.new('RGBA', c.size, 0); bl = img(blade()); b.paste(bl, (750+0, 720-30), bl)
dirn = 60.2; b = b.rotate(-dirn, center=(750, 720), resample=Image.BICUBIC, translate=(400+345-750, 200+640-720))
o = Image.new('RGBA', c.size, 0); o.alpha_composite(b); o.alpha_composite(c)
# turn it so the blade points along +x with the wrist kept at a known pixel
wrist = (400+374, 200+590)
o = o.rotate(dirn, center=wrist, resample=Image.BICUBIC)
save(o, 'duel_sword', SC, (wrist[0]-130, wrist[1]-170, wrist[0]+700, wrist[1]+130))

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build_field_sprites.py')).read())
