#!/usr/bin/env python3
"""Makes tests/fixtures/iphone.heic: a tiny HEIC laid out like an iPhone photo.

- HEVC, stored landscape 96x64 with an `irot` rotation (EXIF Orientation 6),
  so it displays as a 64x96 portrait, like a phone held upright;
- a Display P3 ICC profile (matrix/TRC, the primaries Apple uses);
- EXIF with Make/Model/DateTimeOriginal.

Stored quadrants (P3 values): top-left red, top-right green, bottom-left blue,
bottom-right grey. Once rotated for display: top-left blue, top-right red,
bottom-left grey, bottom-right green.

usage: pip install pillow pillow-heif && python3 tools/heic_fixture.py
"""
import struct
from pathlib import Path

import pillow_heif
from PIL import Image

W, H = 96, 64
QUAD = {  # 8-bit Display P3 values
    'tl': (204, 51, 51),
    'tr': (51, 204, 51),
    'bl': (51, 51, 204),
    'br': (128, 128, 128),
}


def s15(v: float) -> bytes:
    return struct.pack('>i', round(v * 65536))


def icc_display_p3() -> bytes:
    """A minimal ICC v4 display profile: Display P3 primaries (D50-adapted), sRGB curve."""
    def tag_xyz(x, y, z):
        return b'XYZ ' + b'\0' * 4 + s15(x) + s15(y) + s15(z)

    def tag_desc(text):
        s = text.encode('utf-16-be')
        return b'mluc' + b'\0' * 4 + struct.pack('>II', 1, 12) + b'enUS' + struct.pack('>II', len(s), 28) + s

    para = b'para' + b'\0' * 4 + struct.pack('>HH', 3, 0) + s15(2.4) + s15(1 / 1.055) + s15(0.055 / 1.055) + s15(1 / 12.92) + s15(0.04045)
    tags = [
        (b'desc', tag_desc('Display P3')),
        (b'wtpt', tag_xyz(0.9642, 1.0, 0.8249)),
        (b'rXYZ', tag_xyz(0.51512, 0.24120, -0.00105)),
        (b'gXYZ', tag_xyz(0.29198, 0.69225, 0.04189)),
        (b'bXYZ', tag_xyz(0.15710, 0.06657, 0.78407)),
        (b'rTRC', para), (b'gTRC', para), (b'bTRC', para),
    ]
    table_len = 4 + 12 * len(tags)
    offset = 128 + table_len
    table, data = struct.pack('>I', len(tags)), b''
    for sig, body in tags:
        body += b'\0' * (-len(body) % 4)
        table += sig + struct.pack('>II', offset + len(data), len(body))
        data += body
    size = 128 + table_len + len(data)
    header = struct.pack('>I', size) + b'appl' + bytes([4, 0x40, 0, 0]) + b'mntrRGB XYZ ' + struct.pack('>6H', 2026, 1, 1, 0, 0, 0)
    header += b'acspAPPL' + b'\0' * 4 + b'\0' * 4 + b'\0' * 4 + b'\0' * 8 + struct.pack('>I', 0)
    header += s15(0.9642) + s15(1.0) + s15(0.8249) + b'\0' * 4
    header += b'\0' * (128 - len(header))
    return header + table + data


def exif() -> bytes:
    ex = Image.Exif()
    ex[0x010F] = 'Apple'
    ex[0x0110] = 'iPhone 15 Pro'
    ex[0x0112] = 6
    ex.get_ifd(0x8769)[0x9003] = '2026:11:30 12:34:56'
    return ex.tobytes()


def main() -> None:
    img = Image.new('RGB', (W, H))
    px = img.load()
    for y in range(H):
        for x in range(W):
            px[x, y] = QUAD[('t' if y < H // 2 else 'b') + ('l' if x < W // 2 else 'r')]
    out = Path(__file__).resolve().parent.parent / 'tests/fixtures/iphone.heic'
    pillow_heif.register_heif_opener()
    img.save(out, format='HEIF', quality=95, chroma=444, icc_profile=icc_display_p3(), exif=exif())
    print(out, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
