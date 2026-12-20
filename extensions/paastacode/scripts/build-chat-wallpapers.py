"""Generate the three original, deterministic PaastaCode chat wallpapers."""
from pathlib import Path
import math
import random

from PIL import Image, ImageDraw

W, H = 3840, 2160
root = Path(__file__).resolve().parents[1] / "web" / "chat-wallpapers"
root.mkdir(exist_ok=True)

def canvas(top, bottom, glow, at):
    small = Image.new("RGB", (480,270))
    pix = small.load()
    for y in range(270):
        for x in range(480):
            u,v=x/479,y/269
            k=math.exp(-(((u-at[0])*2.4)**2+((v-at[1])*2.7)**2)*2.1)
            pix[x,y]=tuple(round(a+(b-a)*v+c*k) for a,b,c in zip(top,bottom,glow))
    image=small.resize((W,H),Image.Resampling.BICUBIC)
    return image,ImageDraw.Draw(image,"RGBA")

def save(image, name):
    image.save(root / (name+".webp"),quality=86,method=6)
    image.resize((480,270),Image.Resampling.LANCZOS).save(root / (name+"-thumb.webp"),quality=83,method=6)

img,d=canvas((9,17,29),(6,15,20),(9,45,43),(.79,.70))
# Elevation traces, denser near the horizon and unobtrusive in the reading lane.
for i in range(35):
    points=[]
    for x in range(-20,W+25,12):
        u=x/W
        amp=102+350*math.exp(-((u-.8)*4.7)**2)+145*math.exp(-((u-.13)*5)**2)
        y=1050+i*31+amp*(.67*math.sin(13*u+i*.07)+.23*math.sin(30*u+i*.047)+.10*math.cos(61*u+i*.035))
        points.append((x,round(y)))
    d.line(points,fill=(59,204,173,88 if i%7==0 else 41),width=3 if i%7==0 else 2)
for i in range(6):
    x=3180+i*41
    d.line([(x,206),(x,222)],fill=(130,221,199,92),width=2)
save(img,"terminal-ridge")

img,d=canvas((8,13,29),(13,13,30),(16,28,69),(.18,.67))
for x in range(0,W,84): d.line((x,0,x,H), fill=(109,156,246,15 if x%336 else 27),width=2)
for y in range(0,H,84): d.line((0,y,W,y), fill=(109,156,246,15 if y%336 else 27),width=2)
for ox,oy,flip in [(280,1500,1),(3530,350,-1),(3450,1760,-1)]:
    for t in range(8):
        pts=[(ox-160*flip,oy+t*27),(ox+t*37*flip,oy+t*27),
             (ox+(155+t*37)*flip,oy-155+t*27),(ox+(380+t*37)*flip,oy-155+t*27)]
        d.line(pts, fill=(96,156,255,104 if t in (0,4) else 59),width=3)
        x,y=pts[-1];d.ellipse((x-8,y-8,x+8,y+8),outline=(125,177,255,122),width=3)
for size in (105,140,175):
    x,y=362,470
    d.line([(x,y-size),(x+size,y),(x,y+size),(x-size,y),(x,y-size)],fill=(125,177,255,68),width=3)
save(img,"circuit-blueprint")

img,d=canvas((15,11,25),(8,12,25),(27,13,46),(.77,.53))
rng=random.Random(301)
for i in range(860):
    x,y=rng.randrange(W),rng.randrange(H)
    s=rng.choices([1,2,3], weights=[60,34,6])[0]
    d.ellipse((x-s,y-s,x+s,y+s),fill=(191,181,232,rng.randrange(18,122)))
for x,y,c in [(374,1370,(171,133,242)),(3120,760,(164,131,229)),(3130,1350,(98,154,225))]:
    d.ellipse((x-173,y-173,x+173,y+173),outline=(*c,38),width=2)
    d.ellipse((x-147,y-147,x+147,y+147),outline=(*c,61),width=3)
    d.line([(x-120,y+20),(x-28,y+20),(x+35,y-55),(x+115,y-55)],fill=(*c,133),width=4)
    for dx,dy in [(-120,20),(-28,20),(35,-55),(115,-55)]:
        d.ellipse((x+dx-9,y+dy-9,x+dx+9,y+dy+9),fill=(*c,181))
save(img,"branch-orbit")
