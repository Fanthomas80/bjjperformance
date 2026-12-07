"""Generate the PNG app icons (barbell mark on the app background).

Usage:  python tools/generate-icons.py      (requires Pillow; only needed when changing the icon)
"""
from pathlib import Path
from PIL import Image, ImageDraw

BG = (11, 15, 20, 255)        # #0B0F14
ACCENT = (52, 211, 153, 255)  # #34D399
OUT = Path(__file__).resolve().parent.parent / "icons"
SS = 4  # supersampling factor for smooth edges


def draw_mark(draw, size, scale):
    """Barbell centred in a size×size canvas; scale shrinks it for maskable safe zone."""
    c = size / 2
    u = size * scale / 100  # 1 unit = 1% of the mark box
    bar_h = 6 * u
    draw.rounded_rectangle([c - 40 * u, c - bar_h / 2, c + 40 * u, c + bar_h / 2], radius=bar_h / 2, fill=ACCENT)
    for side in (-1, 1):
        for offset, height in ((22, 46), (31, 34)):
            x = c + side * offset * u
            w = 7 * u
            draw.rounded_rectangle([x - w / 2, c - height / 2 * u, x + w / 2, c + height / 2 * u], radius=2.5 * u, fill=ACCENT)


def make(size, name, scale=1.0, rounded=False):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0) if rounded else BG)
    draw = ImageDraw.Draw(img)
    if rounded:
        draw.rounded_rectangle([0, 0, big - 1, big - 1], radius=big * 0.22, fill=BG)
    draw_mark(draw, big, scale)
    img = img.resize((size, size), Image.LANCZOS)
    if not rounded:
        img = img.convert("RGB")  # opaque: iOS applies its own mask
    img.save(OUT / name, optimize=True)
    print("wrote", name)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    make(180, "apple-touch-icon.png")
    make(192, "icon-192.png")
    make(512, "icon-512.png")
    make(512, "icon-maskable-512.png", scale=0.72)
