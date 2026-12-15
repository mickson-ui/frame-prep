"""Independent check of files downloaded by the e2e run (uses Pillow, not the app).

For each project dir under test-output/ it checks the single download and the ZIP:
- the bytes are really WebP (RIFF....WEBP signature, Pillow decodes as WEBP)
- dimensions equal what the UI displayed; byte size equals what the UI displayed
- filenames are unique and descriptive
- pixels match the source cropped at the UI's rect (and clearly do NOT match a
  rect shifted by a few percent, so the check can tell framing apart)
- alpha survives for the transparent sample
- no export is larger than its crop (never upscaled)
Usage: python3 scripts/verify_exports.py test-output
"""
import io, json, sys, zipfile
from pathlib import Path
from PIL import Image, ImageChops, ImageOps, ImageStat

root = Path(sys.argv[1] if len(sys.argv) > 1 else "test-output")
failures = 0


def check(cond, msg):
    global failures
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond:
        failures += 1


def source_path(samples, name, index_among_same):
    if name == "screen.png":
        return Path(samples) / ("dup-a" if index_among_same == 0 else "dup-b") / "screen.png"
    return Path(samples) / name


def flatten(im):
    """Composite RGBA on mid-grey so colour hidden under alpha=0 doesn't count
    (WebP encoders may legitimately discard it)."""
    bg = Image.new("RGBA", im.size, (128, 128, 128, 255))
    return Image.alpha_composite(bg, im).convert("RGB")


def on_white(im):
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    return Image.alpha_composite(bg, im.convert("RGBA")).convert("RGB")


def rgb_diff(a, b):
    return sum(ImageStat.Stat(ImageChops.difference(a.convert("RGB"), b.convert("RGB"))).mean) / 3


LEAK_MARKERS = [b"SECRET-DESCRIPTION", b"SECRET-COMMENT", b"FramePrepTestCam", b"GPS-Leak-Check", b"Exif\x00\x00"]


def jpeg_segments(data):
    """List JPEG marker segments before the image data (APPn, COM, ...)."""
    out, i = [], 2
    while i + 4 <= len(data) and data[i] == 0xFF:
        m = data[i + 1]
        if m == 0xDA:  # start of scan
            break
        ln = int.from_bytes(data[i + 2:i + 4], "big")
        out.append((m, data[i + 4:i + 4 + min(ln - 2, 12)]))
        i += 2 + ln
    return out


def mean_diff(a, b):
    d = ImageChops.difference(flatten(a), flatten(b))
    da = ImageChops.difference(a.getchannel("A"), b.getchannel("A"))
    return (sum(ImageStat.Stat(d).mean) / 3 + ImageStat.Stat(da).mean[0]) / 2


def verify(data: bytes, label: str, it: dict, samples: str, seen_names: dict):
    is_jpg = it["filename"].endswith(".jpg")
    if is_jpg:
        check(data[:3] == b"\xff\xd8\xff" and data[-2:] == b"\xff\xd9", f"{label}: JPEG SOI/EOI markers")
    else:
        check(data[:4] == b"RIFF" and data[8:12] == b"WEBP", f"{label}: RIFF/WEBP signature")
    im = Image.open(io.BytesIO(data))
    want_fmt = "JPEG" if is_jpg else "WEBP"
    check(im.format == want_fmt, f"{label}: Pillow reads format {im.format}")
    check(list(im.size) == it["out"], f"{label}: size {im.size} == UI {it['out']}")
    check(len(data) == it["bytes"], f"{label}: {len(data)} bytes == UI {it['bytes']}")
    x, y, w, h = it["crop"]
    if it.get("upscale"):
        check(im.size[0] > w, f"{label}: enlarged from crop {w}x{h} only with consent (Reel Cover)")
    else:
        check(im.size[0] <= w and im.size[1] <= h, f"{label}: not upscaled (crop {w}x{h})")
    # No source metadata in either format: no EXIF/GPS/comment, no marker strings anywhere in the bytes.
    leaks = [m.decode("latin1") for m in LEAK_MARKERS if m in data]
    check(not im.getexif() and not leaks, f"{label}: no EXIF/GPS/comment (exif tags {len(im.getexif())}, leaks {leaks})")
    if is_jpg:
        segs = jpeg_segments(data)
        bad = [hex(m) for m, head in segs if m == 0xFE or (0xE1 <= m <= 0xEF and not head.startswith(b"ICC_PROFILE"))]
        check(not bad, f"{label}: only JFIF/ICC header segments ({[hex(m) for m, _ in segs]})")
        check(im.mode in ("RGB", "L"), f"{label}: no alpha in JPG (mode {im.mode})")

    idx = seen_names.setdefault(it["source"], 0)
    seen_names[it["source"]] += 1
    with Image.open(source_path(samples, it["source"], idx)) as src0:
        src = ImageOps.exif_transpose(src0).convert("RGBA")  # what the user sees: EXIF orientation applied
        got = im.convert("RGBA")

        def ref(dx, dy):
            return src.crop((x + dx, y + dy, x + dx + w, y + dy + h)).resize(im.size, Image.LANCZOS)

        diff = (lambda a, b: rgb_diff(a.convert("RGB"), on_white(b))) if is_jpg else mean_diff
        d0 = diff(got, ref(0, 0))
        # Shift by 4% of the crop (or 12px) where possible to prove discrimination.
        sx = max(12, w // 25)
        dx = sx if x + w + sx <= src.width else (-sx if x - sx >= 0 else 0)
        sy = max(12, h // 25)
        dy = sy if y + h + sy <= src.height else (-sy if y - sy >= 0 else 0)
        d_shift = diff(got, ref(dx, dy)) if (dx or dy) else None
        check(d0 < 6, f"{label}: matches source crop {it['crop']} (mean diff {d0:.2f})")
        if d_shift is not None:
            check(d_shift > d0 * 2 and d_shift > 4, f"{label}: shifted crop ({dx},{dy}) differs clearly ({d_shift:.2f})")
        if it["source"] == "screen.png":
            other = source_path(samples, "screen.png", 1 - idx)
            with Image.open(other) as o:
                o = o.convert("RGBA").crop((x, y, x + w, y + h)).resize(im.size, Image.LANCZOS)
                dother = diff(got, o)
            check(dother > d0 * 3, f"{label}: is duplicate #{idx + 1}, not the other one (other diff {dother:.2f})")
        if "exif" in it["source"]:
            check(src.size == (src0.size[1], src0.size[0]), f"{label}: source stored {src0.size}, shown upright {src.size}")
            sideways = src0.convert("RGBA").resize(im.size, Image.LANCZOS) if src0.size == im.size else None
            check(sideways is None, f"{label}: output is upright, not the stored sideways pixels")
        if "transparent" in it["source"]:
            if is_jpg:
                # Where the source is fully transparent, the JPG must be white (not black).
                a = src.crop((x, y, x + w, y + h)).resize(im.size, Image.NEAREST).getchannel("A")
                mask = a.point(lambda v: 255 if v == 0 else 0)
                stat = ImageStat.Stat(got.convert("RGB"), mask)
                mn = [round(v) for v in stat.mean] if stat.count[0] else None
                check(mn is not None and min(mn) >= 245, f"{label}: transparent areas flattened to white (mean {mn})")
            else:
                amin, amax = got.getchannel("A").getextrema()
                check(im.mode == "RGBA" and amin == 0 and amax == 255, f"{label}: alpha kept (mode {im.mode}, A {amin}..{amax})")


for proj in sorted(p for p in root.iterdir() if (p / "manifest.json").exists()):
    print(f"\n== {proj.name}")
    m = json.loads((proj / "manifest.json").read_text())
    items = {i["filename"]: i for i in m["items"]}
    names = [i["filename"] for i in m["items"]]
    check(len(set(n.lower() for n in names)) == len(names), f"{len(names)} unique filenames: {names}")

    single = proj / "single" / m["single"]
    check(single.exists(), f"single download saved as {m['single']}")
    verify(single.read_bytes(), "single " + m["single"], items[m["single"]], m["samples"], {})

    with zipfile.ZipFile(proj / m["zip"]) as z:
        check(z.testzip() is None, f"ZIP {m['zip']} CRCs valid")
        zn = z.namelist()
        check(sorted(zn) == sorted(names), f"ZIP has exactly the {len(names)} expected entries")
        seen = {}
        for it in m["items"]:  # manifest order == batch order (needed for duplicates)
            verify(z.read(it["filename"]), "zip " + it["filename"], it, m["samples"], seen)
        if "batchExport" in m:
            zbytes = sum(z.getinfo(n).file_size for n in zn)
            check(zbytes == m["batchExport"], f"batch total shown {m['batchExport']} B == sum of ZIP entries {zbytes} B")
            seen_src = {}
            src_bytes = 0
            for it in m["items"]:
                i = seen_src.setdefault(it["source"], 0)
                seen_src[it["source"]] += 1
                src_bytes += source_path(m["samples"], it["source"], i).stat().st_size
            check(src_bytes == m["batchOriginal"], f"originals total shown {m['batchOriginal']} B == source files {src_bytes} B")

# Native encoder vs bundled fallback: same crop, same size, same quality setting,
# so the decoded pixels should be nearly identical.
for nat in sorted(p for p in root.iterdir() if (p / "manifest.json").exists() and not p.name.endswith("-fallback")):
    fb = root / (nat.name + "-fallback")
    if not (fb / "manifest.json").exists():
        continue
    print(f"\n== {nat.name} (browser encoder) vs {fb.name} (bundled encoder)")
    mn, mf = (json.loads((d / "manifest.json").read_text()) for d in (nat, fb))
    check(mn.get("encoder") == "native" and mf.get("encoder") == "wasm", f"encoders: {mn.get('encoder')} / {mf.get('encoder')}")
    key = lambda m: [(i["filename"], i["crop"], i["out"]) for i in m["items"]]
    check(key(mn) == key(mf), "identical filenames, crop rects and output sizes in both runs")
    with zipfile.ZipFile(nat / mn["zip"]) as zn, zipfile.ZipFile(fb / mf["zip"]) as zf:
        for it in mn["items"]:
            f = it["filename"]
            a = Image.open(io.BytesIO(zn.read(f))).convert("RGBA")
            b = Image.open(io.BytesIO(zf.read(f))).convert("RGBA")
            same = a.size == b.size
            d = mean_diff(a, b) if same else 99
            nb, fbb = len(zn.read(f)), len(zf.read(f))
            check(same and d < 2, f"{f}: {a.size} vs {b.size}, pixel diff {d:.2f}, bytes {nb} vs {fbb}")

print(f"\n{'ALL CHECKS PASSED' if failures == 0 else f'{failures} CHECK(S) FAILED'}")
sys.exit(1 if failures else 0)
