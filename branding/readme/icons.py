"""The icons of the home screen, from the emblem: python3 branding/readme/icons.py

assets/icons/icon-192.png, icon-512.png    the emblem as it is
             maskable-512.png              small enough for whatever shape a phone cuts out
             apple-touch-icon.png          180, on a plate: iOS puts black where nothing is

SPDX-License-Identifier: GPL-3.0-or-later
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets' / 'icons'
PLATE = (27, 30, 29, 255)

emblem = Image.open(ROOT / 'branding' / 'readme' / 'emblem.png').convert('RGBA')
# What is almost not there is dirt from the cutting out.
emblem.putalpha(emblem.getchannel('A').point(lambda a: 0 if a < 40 else a))
emblem = emblem.crop(emblem.getbbox())


def icon(name, size, share, plate=(0, 0, 0, 0)):
    out = Image.new('RGBA', (size, size), plate)
    side = round(size * share)
    # Premultiplied, or the colour of what cannot be seen creeps in at the rim.
    small = emblem.convert('RGBa').resize((side, side), Image.LANCZOS).convert('RGBA')
    out.alpha_composite(small, ((size - side) // 2, (size - side) // 2))
    out = out.quantize(256, method=Image.Quantize.FASTOCTREE) if plate[3] == 0 else out.convert('RGB').quantize(256)
    out.save(OUT / name, optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
icon('icon-192.png', 192, 1)
icon('icon-512.png', 512, 1)
icon('maskable-512.png', 512, 0.78, PLATE)
icon('apple-touch-icon.png', 180, 0.92, PLATE)
