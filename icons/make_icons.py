"""Draws the extension icons (16, 32, 48 and 128 px) into this folder.

Run with: python3 icons/make_icons.py   (needs Pillow: pip install pillow)
Each icon is drawn at 512 px and scaled down for smooth edges.
"""
from pathlib import Path

from PIL import Image, ImageDraw

BASE = 512
INDIGO = (79, 70, 229, 255)        # matches --accent-dark in styles.css
CARD = (255, 255, 255, 255)
FIELD = (199, 210, 254, 255)       # light indigo "form field" lines
FIELD_FILLED = (99, 102, 241, 255) # filled-in field
BOLT = (250, 204, 21, 255)
BOLT_OUTLINE = (79, 70, 229, 255)


def draw_icon(simple: bool) -> Image.Image:
    img = Image.new("RGBA", (BASE, BASE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Background: rounded square
    d.rounded_rectangle([16, 16, BASE - 16, BASE - 16], radius=110, fill=INDIGO)

    # White form card
    d.rounded_rectangle([110, 80, 402, 432], radius=36, fill=CARD)

    if simple:
        # Small sizes: two thick field lines only
        d.rounded_rectangle([160, 170, 352, 222], radius=24, fill=FIELD_FILLED)
        d.rounded_rectangle([160, 280, 352, 332], radius=24, fill=FIELD)
        return img

    # Form fields: the first two "filled in", the rest empty
    # (top, right edge, color); the lower lines are shorter to make room for the bolt
    rows = [(150, 362, FIELD_FILLED), (215, 362, FIELD_FILLED), (280, 262, FIELD), (345, 242, FIELD)]
    for top, right, color in rows:
        d.rounded_rectangle([150, top, right, top + 36], radius=18, fill=color)

    # Lightning bolt in the bottom-right corner, with an outline so it stands out on the card
    bolt = [(392, 226), (282, 372), (352, 372), (316, 486), (456, 318), (382, 318), (428, 226)]
    d.polygon(bolt, fill=BOLT, outline=BOLT_OUTLINE, width=16)
    return img


def main() -> None:
    out = Path(__file__).parent
    detailed, simple = draw_icon(simple=False), draw_icon(simple=True)
    for size in (16, 32, 48, 128):
        source = simple if size <= 16 else detailed
        source.resize((size, size), Image.LANCZOS).save(out / f"icon{size}.png")
        print(f"Saved icon{size}.png")


if __name__ == "__main__":
    main()
