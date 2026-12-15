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

# EXIF-rotated JPG with metadata that must NOT survive export: the pixels are
# stored sideways (2532x1170 landscape) with Orientation=6, so a correct viewer
# shows the upright 1170x2532 portrait. Also carries GPS, camera and a comment.
from PIL import ExifTags
with Image.open(d / "portrait-mobile.png") as im:
    stored = im.convert("RGB").transpose(Image.Transpose.ROTATE_90)  # 90° counter-clockwise
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 6  # "rotate 90° clockwise to display"
    exif[ExifTags.Base.Make] = "FramePrepTestCam"
    exif[ExifTags.Base.Model] = "GPS-Leak-Check"
    exif[ExifTags.Base.ImageDescription] = "SECRET-DESCRIPTION"
    exif[ExifTags.IFD.GPSInfo] = {
        ExifTags.GPS.GPSLatitudeRef: "N", ExifTags.GPS.GPSLatitude: (51.0, 30.0, 0.0),
        ExifTags.GPS.GPSLongitudeRef: "W", ExifTags.GPS.GPSLongitude: (0.0, 7.0, 0.0),
    }
    stored.save(d / "rotated-exif6.jpg", quality=90, exif=exif, comment=b"SECRET-COMMENT")
    print(f"rotated-exif6.jpg  stored {stored.size[0]}x{stored.size[1]}, Orientation=6, GPS")

# Small 800 px source: too small for Reel Cover without enlarging (9:16 crop is 338 × 600).
with Image.open(d / "wide-dashboard.png") as im:
    im.convert("RGB").resize((800, 600)).save(d / "small-800.jpg", quality=88)
    print("small-800.jpg  800x600")
