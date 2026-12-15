"""Optional: JPG and WebP inputs derived from the PNG samples (needs Pillow).
Usage: python3 scripts/make-extra-samples.py <samplesDir>"""
import sys
from pathlib import Path
from PIL import Image

d = Path(sys.argv[1] if len(sys.argv) > 1 else "samples")
with Image.open(d / "wide-dashboard.png") as im:
    im.convert("RGB").resize((2400, 1050)).save(d / "photo-wide.jpg", quality=90)
    print("photo-wide.jpg  2400x1050")
with Image.open(d / "dup-a" / "screen.png") as im:
    im.save(d / "already.webp", quality=90)
    print("already.webp  1600x1000")
