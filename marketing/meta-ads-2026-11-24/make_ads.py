#!/usr/bin/env python3
"""Meta install ads, 2026-11-24: three image ads (4:5 feed, 9:16 stories/reels) and a 15 s video
in both sizes. Real app screens (../app-store/shots) in a device frame over the Figma AI scene photos
(../app-store/art), rendered with headless Chrome like make_screenshots_v3.py. Audio is generated
here with ffmpeg oscillators and noise (no music or samples).

Usage: python3 make_ads.py   ->  out/*.png, out/*.mp4
"""
import os, subprocess, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
AS = os.path.join(HERE, '..', 'app-store')
SHOTS, ART = os.path.abspath(os.path.join(AS, 'shots')), os.path.abspath(os.path.join(AS, 'art'))
ICON = os.path.abspath(os.path.join(HERE, '..', '..', 'assets', 'icon.png'))
FONTS = os.path.abspath(os.path.join(HERE, '..', '..', 'node_modules', '@expo-google-fonts', 'dm-sans'))
OUT, WORK = os.path.join(HERE, 'out'), os.path.join(HERE, 'out', 'frames')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
ACCENT = '#3d8bff'
SIZES = {'4x5': (1080, 1350), '9x16': (1080, 1920)}


def css(W, H):
    top = 90 if H == 1350 else 250  # 9:16 keeps text out of the Stories/Reels top bar
    return f'''
@font-face {{ font-family: DM; font-weight: 800; src: url('file://{FONTS}/800ExtraBold/DMSans_800ExtraBold.ttf'); }}
@font-face {{ font-family: DM; font-weight: 500; src: url('file://{FONTS}/500Medium/DMSans_500Medium.ttf'); }}
html, body {{ margin: 0; width: {W}px; height: {H}px; background: #000; overflow: hidden; }}
h1 {{ position: absolute; top: {top}px; left: 0; right: 0; margin: 0; text-align: center; color: #fff;
  font: 800 {108 if H == 1350 else 118}px/1.02 DM, sans-serif; letter-spacing: -2px; z-index: 5; }}
h1 span {{ color: {ACCENT}; }}
p.sub {{ position: absolute; top: {top + (238 if H == 1350 else 258)}px; left: 60px; right: 60px; margin: 0; text-align: center;
  color: rgba(255,255,255,0.86); font: 500 {38 if H == 1350 else 42}px/1.25 DM, sans-serif; z-index: 5; }}
.photo {{ position: absolute; inset: 0; background-size: cover; }}
.shade {{ position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(0,0,0,0.92) 0, rgba(0,0,0,0.78) {top + 330}px,
  rgba(0,0,0,0.1) {top + 700}px, rgba(0,0,0,0) {H - 420}px, rgba(0,0,0,0.75) {H}px); }}
.glow {{ position: absolute; left: 50%; top: 62%; width: 1300px; height: 1300px; transform: translate(-50%, -50%);
  background: radial-gradient(closest-side, rgba(45,140,255,0.32), rgba(45,140,255,0) 70%); }}
.phone {{ position: absolute; box-sizing: content-box; background: #070708; z-index: 4;
  box-shadow: 0 0 0 4px #2b2d31, 0 0 0 9px #c9ccd1, 0 0 0 12px #8d9097, 0 40px 110px rgba(0,0,0,0.85); }}
.screen {{ position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }}
.screen img {{ width: 100%; height: 100%; display: block; }}
.island {{ position: absolute; left: 50%; transform: translateX(-50%); border-radius: 999px; background: #000; }}
.pill {{ position: absolute; left: 50%; transform: translateX(-50%); z-index: 6; background: #fff; color: #000; border-radius: 999px;
  padding: 22px 46px; font: 800 40px/1 DM, sans-serif; white-space: nowrap; }}
'''


def phone(shot, width, left, top, tilt=0):
    h, s = round(width * 2622 / 1206), width / 402
    return f'''<div class="phone" style="left:{left}px;top:{top}px;width:{width}px;height:{h}px;padding:{round(width * 0.033)}px;
      border-radius:{round(width * 0.173)}px;transform:rotate({tilt}deg)">
      <div class="screen" style="border-radius:{round(width * 0.142)}px"><img src="file://{SHOTS}/{shot}.png">
      <div class="island" style="top:{round(11 * s)}px;width:{round(125 * s)}px;height:{round(37 * s)}px"></div></div></div>'''


def page(W, H, body, extra=''):
    return f'<!doctype html><html><head><meta charset="utf-8"><style>{css(W, H)}{extra}</style></head><body>{body}</body></html>'


def scene(W, H, first, marked, sub, shot, photo, pos, side='right'):
    """Photo full bleed, headline on top, the phone on one side."""
    tall = H > 1400
    width = 470 if tall else 400
    top = 780 if tall else 520
    left = W - width - 70 if side == 'right' else 70
    tilt = 3 if side == 'right' else -3
    sub_html = f'<p class="sub">{sub}</p>' if sub else ''
    return page(W, H, f'''<div class="photo" style="background-image:url('file://{ART}/{photo}.png');background-position:{pos}"></div>
<div class="shade"></div><h1>{first}<br><span>{marked}</span></h1>{sub_html}{phone(shot, width, left, top, tilt)}''')


def hero(W, H, first, marked, sub, pill=None):
    tall = H > 1400
    ph = 1500 if tall else 1050
    width = 430 if tall else 330
    pill_html = f'<div class="pill" style="bottom:{360 if tall else 70}px">{pill}</div>' if pill else ''
    extra = f'''.p {{ position: absolute; bottom: 0; height: {ph}px; z-index: 2; }}
.p.f {{ left: -{round(ph * 0.2)}px; -webkit-mask-image: linear-gradient(to right, #000 55%, transparent 90%); }}
.p.m {{ right: -{round(ph * 0.2)}px; -webkit-mask-image: linear-gradient(to left, #000 55%, transparent 90%); }}
.foot {{ position: absolute; left: 0; right: 0; bottom: 0; height: {round(ph * 0.35)}px; z-index: 3; background: linear-gradient(to bottom, rgba(0,0,0,0), #000 85%); }}'''
    return page(W, H, f'''<div class="glow"></div><img class="p f" src="file://{ART}/marine-female.png"><img class="p m" src="file://{ART}/marine-male.png">
<div class="foot"></div><h1>{first}<br><span>{marked}</span></h1><p class="sub">{sub}</p>
{phone('a_train', width, round((W - width) / 2) - 12, H - (980 if tall else 620))}{pill_html}''', extra)


def endcard(W, H):
    tall = H > 1400
    y = 560 if tall else 330
    extra = f'''.logo {{ position: absolute; left: 50%; top: {y}px; width: 260px; transform: translateX(-50%); border-radius: 58px; z-index: 5;
  box-shadow: 0 30px 90px rgba(45,140,255,0.35); }}
.name {{ position: absolute; top: {y + 310}px; left: 0; right: 0; text-align: center; color: #fff; font: 800 96px/1 DM, sans-serif; letter-spacing: 10px; z-index: 5; }}
.tag {{ position: absolute; top: {y + 440}px; left: 0; right: 0; text-align: center; color: #fff; font: 800 64px/1.1 DM, sans-serif; z-index: 5; }}
.tag span {{ color: {ACCENT}; }}
.small {{ position: absolute; top: {y + 750}px; left: 0; right: 0; text-align: center; color: rgba(255,255,255,0.7); font: 500 34px/1 DM, sans-serif; z-index: 5; }}'''
    return page(W, H, f'''<div class="glow" style="top:{y + 300}px"></div><img class="logo" src="file://{ICON}">
<div class="name">GRUNTZ</div><div class="tag">Train like a <span>soldier.</span></div>
<div class="pill" style="top:{y + 600}px">Free on iPhone</div><div class="small">Built by a former U.S. Marine</div>''', extra)


def render(markup, path, W, H):
    html = path + '.html'
    with open(html, 'w') as f:
        f.write(markup)
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
                    f'--window-size={W},{H}', '--force-device-scale-factor=1', f'--screenshot={path}', f'file://{html}'],
                   check=True, capture_output=True)
    os.remove(html)


# Image ads: name -> builder
ADS = {
    'soldier': lambda W, H: hero(W, H, 'Train like a', 'soldier', 'One mission a day. Built by a former U.S. Marine.'),
    'pt_test': lambda W, H: scene(W, H, 'Ace your', 'PT test', 'Army AFT, Marine PFT, Navy PRT and more.', 'a_test', 'scene-sprint', '30% center', 'right'),
    'ruck': lambda W, H: scene(W, H, 'Track every', 'ruck and run', 'GPS pace, distance, elevation and pack weight.', 'a_track', 'scene-ruck', '20% center', 'right'),
}

# Video cards: (seconds, builder)
CARDS = [
    (1.6, lambda W, H: page(W, H, f'''<div class="photo" style="background-image:url('file://{ART}/scene-sprint.png');background-position:35% center"></div>
<div class="shade" style="background:rgba(0,0,0,0.35)"></div><h1 style="top:{H // 2 - 130}px;font-size:150px">ARE YOU<br><span>READY?</span></h1>''')),
    (2.0, lambda W, H: scene(W, H, 'One mission', 'every day', None, 'a_train', 'scene-pullup', '25% center', 'right')),
    (2.0, lambda W, H: scene(W, H, 'Log every', 'set', None, 'a_log', 'scene-deadlift', '20% center', 'right')),
    (2.0, lambda W, H: scene(W, H, 'Ace your', 'PT test', None, 'a_test', 'scene-sprint', '30% center', 'right')),
    (2.0, lambda W, H: scene(W, H, 'Track every', 'ruck and run', None, 'a_track', 'scene-ruck', '20% center', 'right')),
    (2.0, lambda W, H: scene(W, H, 'Train as', 'a team', None, 'a_team', 'scene-team', '15% center', 'right')),
    (3.4, endcard),
]
FADE, FPS = 0.3, 30


def video(size):
    W, H = SIZES[size]
    inputs, filters, frames = [], [], []
    for i, (dur, build) in enumerate(CARDS):
        png = os.path.join(WORK, f'card{i}_{size}.png')
        render(build(W, H), png, W, H)
        n = round((dur + FADE) * FPS)
        inputs += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur + FADE:.2f}', '-i', png]
        # slow push-in: scale up 1.12x over the card, crop the centre
        filters.append(f'[{i}]scale={W * 2}:-1,zoompan=z=\'1+0.06*on/{n}\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=1:s={W}x{H}:fps={FPS},setsar=1,format=yuv420p[v{i}]')
    total, prev, off = 0.0, 'v0', 0.0
    for i in range(1, len(CARDS)):
        off += CARDS[i - 1][0]
        filters.append(f'[{prev}][v{i}]xfade=transition=fade:duration={FADE}:offset={off - FADE * 0:.2f}[x{i}]')
        prev = f'x{i}'
    total = sum(d for d, _ in CARDS) + FADE
    # original beat: 120 bpm kick + hats + low pulse, generated here
    beat = (f"aevalsrc='0.9*sin(2*PI*(45+90*exp(-30*mod(t,0.5)))*mod(t,0.5))*exp(-9*mod(t,0.5))"
            f"+0.12*(random(0)*2-1)*exp(-55*mod(t+0.25,0.5))"
            f"+0.18*sin(2*PI*55*t)*(0.6+0.4*sin(2*PI*0.5*t))':s=48000:d={total:.2f}")
    inputs += ['-f', 'lavfi', '-i', beat]
    a = len(CARDS)
    filters.append(f'[{a}]volume=0.8,afade=t=in:d=0.3,afade=t=out:st={total - 1.2:.2f}:d=1.2,aformat=channel_layouts=stereo[a]')
    out = os.path.join(OUT, f'gruntz_train_like_a_soldier_{size}_15s.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(filters), '-map', f'[{prev}]', '-map', '[a]',
                    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', str(FPS),
                    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-t', f'{total:.2f}', out], check=True)
    return out


def main():
    os.makedirs(WORK, exist_ok=True)
    for name, build in ADS.items():
        for size, (W, H) in SIZES.items():
            png = os.path.join(OUT, f'gruntz_{name}_{size}.png')
            render(build(W, H), png, W, H)
            subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '92', png, '--out', png[:-4] + '.jpg'],
                           check=True, capture_output=True)
            print('wrote', png)
    for size in SIZES:
        print('wrote', video(size))
    shutil.rmtree(WORK)


if __name__ == '__main__':
    main()
