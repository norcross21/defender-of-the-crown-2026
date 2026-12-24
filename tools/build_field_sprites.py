# Included by build_layered_sprites.py: joust, battlefield and siege sprites.
def webp(a, name, scale=1.0, crop=None, q=88):
    im = a if isinstance(a, Image.Image) else img(a)
    if crop: im = im.crop(crop)
    if scale != 1: im = im.resize((round(im.width*scale), round(im.height*scale)), Image.LANCZOS)
    im.save(f'{OUT}/{name}.webp', quality=q, method=6, alpha_quality=95); print(name, im.size); return im

# ---- joust: the head-on rider, split so he can leave the saddle
left = load('left'); ls = left.shape
rgb = left.copy(); rgb[..., 3] = 255
H, Sx, V = hsv(rgb)
pen = (((H > 185) & (H < 255) & (Sx > .30)) | ((H > 28) & (H < 60) & (Sx > .42) & (V > .35))).astype(np.uint8)
pen = cv2.morphologyEx(cv2.morphologyEx(pen, cv2.MORPH_OPEN, np.ones((3, 3))), cv2.MORPH_CLOSE, np.ones((13, 13)))
pen = cv2.GaussianBlur(pen.astype(np.float32), (0, 0), 1.2)*poly(ls, pt(6,110, 236,96, 226,170, 206,214, 180,262, 6,262))
left[..., 3] = np.maximum(left[..., 3], pen*255)
HORSE = pt(248,398, 270,436, 300,444, 316,398, 334,436, 344,480, 338,560, 330,596, 326,640, 338,700, 332,790, 336,880, 300,926, 250,926, 262,1012, 200,1012, 196,850, 176,796, 156,776, 152,730, 176,640, 204,570, 238,500, 256,455)
hm = poly(ls, HORSE, 1.2)
horse, rider = masked(left, hm), masked(left, 1-poly(ls, HORSE, .8))
# paint in what the horse's head was hiding: belly of the surcoat and the shield's inner edge
hole = (hm > .3).astype(np.uint8)*255
patch = cv2.inpaint(np.clip(left[..., :3], 0, 255).astype(np.uint8), hole, 9, cv2.INPAINT_TELEA).astype(np.float32)
fillm = hm*poly(ls, pt(190,440, 300,385, 345,390, 372,600, 330,600, 270,560, 190,600), 2)
rider[..., :3] = rider[..., :3]*(1-fillm[..., None])+patch*fillm[..., None]; rider[..., 3] = np.maximum(rider[..., 3], fillm*255)
def boss(a, cx, cy, w, h):
    k = Image.open(f'{OUT}/joust_knight_crimson.png').convert('RGBA').crop((224, 155, 264, 195))
    m = Image.new('L', (160, 160), 0); ImageDraw.Draw(m).ellipse((10, 10, 150, 150), fill=255); k.putalpha(m.resize(k.size, Image.LANCZOS))
    k = k.resize((w, h), Image.LANCZOS); o = img(a); o.alpha_composite(k, (cx-w//2, cy-h//2)); return np.array(o).astype(np.float32)
rider = boss(rider, 351, 478, 34, 46)
cj = (0, 10, 400, 1016)
save(rider, 'joust_rider', 1, cj); save(horse, 'joust_horse', 1, cj)
# Riderless: the horse alone, with a rounded back and a leather saddle showing behind its neck.
def saddled():
    from PIL import ImageDraw
    base = Image.open(OUT + '/joust_horse.png').convert('RGBA')
    k = 4; lay = Image.new('RGBA', (base.width * k, base.height * k), 0); d = ImageDraw.Draw(lay)
    e = lambda box, c: d.ellipse([v * k for v in box], fill=c)
    e((166, 520, 338, 760), (52, 27, 15, 255))                     # barrel of the horse
    e((176, 530, 328, 740), (66, 35, 19, 255))
    e((186, 484, 326, 590), (44, 26, 16, 255))                     # saddle, with a lit rim
    e((191, 490, 321, 584), (84, 52, 30, 255))
    e((200, 503, 312, 590), (58, 35, 21, 255))
    lay = lay.resize(base.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.1))
    lay.alpha_composite(base); lay.save(OUT + '/joust_horse_bare.png')
saddled()

# ---- cavalry for the field battle (blue parts are re-tinted in the browser)
A = pt(0,0, 1130,0, 1130,62, 872,160, 706,236, 740,262, 792,244, 804,300, 822,400, 838,500, 838,566, 780,584, 742,600, 756,700, 758,765, 790,796, 799,850, 797,960, 792,1005, 788,1080, 780,1110, 0,1110)
webp(masked(lead, poly(lead.shape, A, 1)), 'cav_lance', .5, (0, 30, 1120, 1100))
webp(lead, 'cav_pair', .5, (0, 30, 1640, 1100))
webp(left, 'cav_front', .5, (0, 0, 400, 1016))

# ---- infantry: helmeted spearman behind a kite shield
half = left[366:624, 338:392].copy(); hh, hw = half.shape[:2]
kite = np.concatenate([half[:, ::-1], half], 1)
yy = np.linspace(0, 1, hh)[:, None]; xx = np.abs(np.linspace(-1, 1, hw*2))[None]
edge = np.where(yy < .28, np.sqrt(np.clip(1-((.28-yy)/.28)**2, 0, 1)), 1-((yy-.28)/.72)**2.1)
kite[..., 3] = 255*np.clip((edge-xx)*18, 0, 1); rim = np.clip(1-np.abs(edge-xx-.05)*16, 0, 1)[..., None]
bad = (left[366:624, 338:392, 3] < 128).astype(np.uint8); bad = np.concatenate([bad[:, ::-1], bad], 1)
kite[..., :3] = cv2.inpaint(np.clip(kite[..., :3], 0, 255).astype(np.uint8), bad, 5, cv2.INPAINT_TELEA)
kite[..., :3] = kite[..., :3]*(1-rim)+np.array([96, 82, 62])*rim
kite = boss(kite, hw, 92, 30, 32)
def spearman(name, helm, col, stagger):
    b = add_head(tunic(stand_src, col, 1.1), lead, *helm, tone=.95)
    c = Image.new('RGBA', (700, 1700), 0); d = ImageDraw.Draw(c)
    d.line((92, 20, 70+40, 1660), fill=(74, 48, 28, 255), width=13); d.line((88, 60, 106, 1660), fill=(120, 84, 50, 255), width=4)
    d.polygon([(92, 0), (76, 74), (92, 128), (108, 74)], fill=(150, 154, 160, 255)); d.polygon([(92, 0), (92, 128), (108, 74)], fill=(92, 96, 104, 255))
    c.alpha_composite(img(b), (20, 380)); k = img(kite).resize((270, 520), Image.LANCZOS).rotate(stagger, expand=True, resample=Image.BICUBIC)
    c.alpha_composite(k, (215, 740)); webp(c, name, .24, (0, 0, 640, 1690), 90)
spearman('foot_a', helm1, '#2f5fae', -4); spearman('foot_b', helm2, '#2f5fae', 5)

# ---- painted timber, shared by the lance and the siege engine
title = np.array(Image.open(f'{HD}/title.jpg').convert('RGB')).astype(np.float32)
def warp(src, quad, w, h):
    a, b, c_, d_ = [np.float32(p) for p in quad]; M = cv2.getPerspectiveTransform(np.float32([a, b, c_, d_]), np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
    return cv2.warpPerspective(src, M, (w, h), flags=cv2.INTER_CUBIC)
plank = warp(title, [(580, 618), (900, 612), (905, 668), (596, 716)], 900, 90)
g = plank.mean(2, keepdims=True); g = np.clip(78+(g-g.mean())*.42, 30, 132)
plank = g*np.array([1.16, .92, .66])
painterly = lambda a, s=9, r=.22: np.dstack([cv2.edgePreservingFilter(np.clip(a[..., :3], 0, 255).astype(np.uint8), flags=1, sigma_s=s, sigma_r=r).astype(np.float32), a[..., 3]])

# lance
LW, LH = 1500, 420; yy, xx = np.mgrid[0:LH, 0:LW].astype(np.float32); v = yy-LH/2
lance = np.zeros((LH, LW, 4), np.float32)
hf = np.interp(xx, [70, 1090, 1500], [9, 33, 40]); r = v/hf
wood = cv2.resize(plank, (LW, 90))[np.clip(((r+1)/2*89), 0, 89).astype(int), xx.astype(int)]
wood = wood*np.array([1.18, .98, .76])
band = ((xx+v*2.4) % 250 < 96) & (xx > 420) & (xx < 1060)
wood = np.where(band[..., None], wood*np.array([1.05, .34, .28]), wood)
shade = np.clip(1.28-.95*np.abs(r+.38)**1.35, .22, 1.35); lance[..., :3] = wood*shade[..., None]; lance[..., 3] = 255*np.clip(hf-np.abs(v)+.5, 0, 1)*(xx > 70)
def steel(r, seed_len=30):
    n = cv2.GaussianBlur(rng.normal(0, 1, (LH, LW)).astype(np.float32), (0, 0), sigmaX=seed_len, sigmaY=2.2)
    return 62+118*np.exp(-((r+.42)/.2)**2)+44*np.exp(-((r-.62)/.16)**2)+n*110
tip = np.interp(xx, [0, 60, 96], [1, 13, 13]); t = np.abs(v) < tip
L = steel(v/tip); m = t & (xx < 96); lance[m] = np.dstack([L*.95, L*.98, L*1.04, np.full_like(L, 255)])[m]
flare = np.interp(xx, [1080, 1130, 1210, 1262, 1280], [36, 58, 118, 176, 170]); m = (np.abs(v) < flare) & (xx > 1080) & (xx < 1280)
L = steel(v/flare, 9)*np.interp(xx, [1080, 1262, 1280], [.9, 1.04, .45]); C = np.dstack([L*.93, L*.97, L*1.02, 255*np.clip(flare-np.abs(v), 0, 1)])
brass = (((xx > 1236) & (xx < 1258)) | ((xx > 1084) & (xx < 1100)))[..., None]; C[..., :3] = np.where(brass, L[..., None]*np.array([1.12, .84, .42]), C[..., :3]); lance[m] = C[m]
m = (xx > 1280) & (xx < 1330); lance[..., :3] *= np.where(m, .45, 1)[..., None]
save(painterly(lance, 7, .18), 'joust_lance_hd')

# siege engine seen from behind; the arm is separate so it can swing
CW, CH = 1100, 860
def beam(cv, p0, p1, w0, w1=None, tone=1.0, offs=0):
    w1 = w0 if w1 is None else w1; p0, p1 = np.array(p0, float), np.array(p1, float); d = p1-p0; L = np.hypot(*d); n = np.array([-d[1], d[0]])/L
    if n[1] > 0 or (abs(n[1]) < .05 and n[0] > 0): n = -n
    tw = int(max(40, L)); start = int(offs) % 200; tex = cv2.resize(plank[:, start:start+int(min(690, max(120, L)))], (tw, 90)).copy()
    s = np.linspace(-1, 1, 90)[:, None, None]; tex *= (1.12-.62*np.clip(s, -1, 1)-.35*np.abs(s)**5)*tone; tex[:3] *= .5; tex[-5:] *= .35
    q4 = np.float32([p0+n*w0/2, p1+n*w1/2, p1-n*w1/2, p0-n*w0/2]); M = cv2.getPerspectiveTransform(np.float32([[0, 0], [tw, 0], [tw, 90], [0, 90]]), q4)
    im = cv2.warpPerspective(tex, M, (cv.shape[1], cv.shape[0]), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
    a = poly(cv.shape, [tuple(p) for p in q4], .7)[..., None]; cv[..., :3] = cv[..., :3]*(1-a)+im*a; cv[..., 3] = np.maximum(cv[..., 3], a[..., 0]*255)
def disc(cv, cx, cy, rx, ry, col, soft=.8):
    a = poly(cv.shape, [(cx+rx*np.cos(t), cy+ry*np.sin(t)) for t in np.linspace(0, 6.283, 60)], soft)[..., None]
    cv[..., :3] = cv[..., :3]*(1-a)+np.array(col)*a; cv[..., 3] = np.maximum(cv[..., 3], a[..., 0]*255)
def wheel(cv, cx, cy, rx, ry, side, tone):
    dep = side*rx*.55
    for k in range(9): disc(cv, cx-dep*(1-k/8), cy, rx, ry, np.array([40, 28, 18])*tone*(1+k*.05))
    disc(cv, cx, cy, rx, ry, np.array([92, 66, 42])*tone); disc(cv, cx, cy, rx*.80, ry*.82, np.array([24, 20, 13])*tone)
    for k in range(5):
        t = k*np.pi/5+.3; beam(cv, (cx-rx*.84*np.cos(t), cy-ry*.86*np.sin(t)), (cx+rx*.84*np.cos(t), cy+ry*.86*np.sin(t)), ry*.13, tone=tone*.95, offs=k*37)
    disc(cv, cx, cy, rx*.27, ry*.22, np.array([58, 50, 44])*tone); disc(cv, cx-rx*.05, cy-ry*.05, rx*.14, ry*.11, np.array([112, 102, 90])*tone)
def iron(cv, x, y, w, h, tone=1):
    disc(cv, x, y, w, h, np.array([38, 35, 34])*tone); disc(cv, x-w*.25, y-h*.3, w*.35, h*.3, np.array([86, 82, 78])*tone, 2)
def rope(cv, x0, x1, y, h, tone=1):
    X = np.arange(CW)[None]; Y = np.arange(CH)[:, None]; u = (Y-y)/(h/2); a = ((X > x0) & (X < x1) & (np.abs(u) < 1)).astype(np.float32)[..., None]
    st = .62+.38*np.sin((X+Y*1.5)*.42); L = 128*st*(1.15-.6*np.abs(u+.25)**1.5)*tone; c3 = np.dstack([L*1.05, L*.86, L*.58]); cv[..., :3] = cv[..., :3]*(1-a)+c3*a; cv[..., 3] = np.maximum(cv[..., 3], a[..., 0]*255)
eng = np.zeros((CH, CW, 4), np.float32)
wheel(eng, 298, 520, 24, 74, -1, .62); wheel(eng, 802, 520, 24, 74, 1, .62)
beam(eng, (330, 500), (770, 500), 34, tone=.62)
beam(eng, (196, 742), (338, 482), 62, 38, .9, 20); beam(eng, (904, 742), (762, 482), 62, 38, .78, 90)
beam(eng, (276, 585), (824, 585), 40, tone=.78, offs=60)
rope(eng, 318, 782, 598, 62); [iron(eng, x, 598, 26, 42) for x in (312, 788)]
for x0, x1, x2, tn in ((292, 330, 214, .98), (808, 770, 886, .84)):
    beam(eng, (x2, 700), (x1, 250), 34, 26, tn*.86, 140); beam(eng, (x0, 640), (x1, 168), 58, 46, tn, 30)
beam(eng, (296, 190), (804, 190), 60, tone=1.02, offs=10)
pad = np.zeros_like(eng); X, Y = np.meshgrid(np.arange(CW), np.arange(CH)); u = (Y-196)/50; pa = np.clip((1-np.abs(u)**2.6-np.clip((np.abs(X-550)-118)/26, 0, 1)**2)*14, 0, 1)
L = 84*(1.22-.72*np.clip(u+.2, -1, 1))*(.84+.16*np.sin(X*.16)**2); pn = cv2.GaussianBlur(rng.normal(0, 1, (CH, CW)).astype(np.float32), (0, 0), 3)*60
eng[..., :3] = eng[..., :3]*(1-pa[..., None])+np.dstack([L*1.12+pn, L*.78+pn*.8, L*.52+pn*.6])*pa[..., None]; eng[..., 3] = np.maximum(eng[..., 3], pa*255)
[iron(eng, x, y, 17, 22) for x, y in ((326, 190), (774, 190), (300, 628), (800, 628))]
beam(eng, (150, 742), (950, 742), 64, tone=1.0, offs=120)
rope(eng, 420, 680, 690, 40, .9); beam(eng, (232, 690), (424, 690), 26, tone=.86); beam(eng, (676, 690), (868, 690), 26, tone=.8)
[iron(eng, x, 742, 20, 30) for x in (214, 886)]
wheel(eng, 118, 722, 42, 124, -1, .98); wheel(eng, 982, 722, 42, 124, 1, .86)
g = np.interp(np.arange(CH), [150, 500, 860], [1.06, .94, .66])[:, None, None]; eng[..., :3] *= g*np.array([1.0, .98, .9])
save(painterly(eng), 'siege_engine', .82)
arm = np.zeros((760, 220, 4), np.float32)
beam(arm, (110, 748), (110, 120), 60, 38, 1.05, 44); [disc(arm, 110, y, 27-(748-y)*.012, 9, (34, 30, 28)) for y in (560, 380, 210)]
disc(arm, 110, 84, 92, 66, (62, 44, 28)); disc(arm, 106, 78, 84, 56, (118, 86, 54)); disc(arm, 110, 82, 70, 44, (30, 21, 14), 3); disc(arm, 112, 94, 52, 26, (56, 40, 26), 6)
save(painterly(arm), 'siege_arm', .82)
