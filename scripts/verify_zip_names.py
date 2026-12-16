#!/usr/bin/env python3
"""Independent check of the ZIPs saved by e2e/zip-names.spec.ts.

Each test-output/zip-names-<project>-<format>/<name>.zip has a <name>.zip.promised.json
holding the byte count and entry names the UI showed before that download. This
script opens every archive with Python's zipfile (not the test's own parser) and
checks it against that promise.

Usage: python3 scripts/verify_zip_names.py [test-output]
"""
import io
import json
import re
import sys
import zipfile
from pathlib import Path

from PIL import Image

SIGNATURES = {
    'png': lambda b: b[:8] == b'\x89PNG\r\n\x1a\n',
    'webp': lambda b: b[:4] == b'RIFF' and b[8:12] == b'WEBP',
    'jpg': lambda b: b[:3] == b'\xff\xd8\xff',
}
PLAIN = re.compile(r'^[^/\\:\x00-\x1f\x7f-\x9f]+$')


def check(path: Path) -> list[str]:
    errors = []
    promised = json.loads(Path(f'{path}.promised.json').read_text())
    raw = path.read_bytes()
    if len(raw) != promised['bytes']:
        errors.append(f'size {len(raw)} != promised {promised["bytes"]}')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        bad = z.testzip()
        if bad:
            errors.append(f'CRC failure in {bad}')
        names = z.namelist()
        if names != promised['names']:
            errors.append(f'entries {names} != promised {promised["names"]}')
        lowered = [n.lower() for n in names]
        if len(set(lowered)) != len(lowered):
            errors.append('case-insensitive duplicate entries')
        for info in z.infolist():
            n = info.filename
            if not PLAIN.match(n) or n.strip() != n or set(n) == {'.'}:
                errors.append(f'not a plain filename: {n!r}')
            if info.compress_type != zipfile.ZIP_STORED:
                errors.append(f'{n}: not STORE')
            ext = n.rsplit('.', 1)[-1]
            data = z.read(n)
            if ext not in SIGNATURES or not SIGNATURES[ext](data):
                errors.append(f'{n}: bytes are not {ext}')
                continue
            with Image.open(io.BytesIO(data)) as im:
                im.load()
                if 'custom' in path.parent.name or path.parent.name.endswith(('-png', '-webp')):
                    if im.size != (1200, 800):
                        errors.append(f'{n}: {im.size} != (1200, 800)')
    return errors


def main(root: str) -> int:
    zips = sorted(Path(root).glob('zip-names-*/*.zip'))
    if not zips:
        print('No zip-names archives found. Run the e2e tests first.')
        return 1
    failed = 0
    for path in zips:
        errors = check(path)
        names = json.loads(Path(f'{path}.promised.json').read_text())['names']
        status = 'ok  ' if not errors else 'FAIL'
        print(f'{status} {path.parent.name}/{path.name}: {len(names)} entries, {path.stat().st_size:,} B, {", ".join(names)}')
        for e in errors:
            print(f'     - {e}')
        failed += bool(errors)
    print(f'\n{len(zips) - failed}/{len(zips)} archives match what the UI promised.')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else 'test-output'))
