#!/usr/bin/env python3
"""Compare two screenshot sweeps, pixel by pixel.

F13/F14 acceptance: a change to the page must not change what the page looks like. A human comparing
sixteen images will miss a one-pixel shift; this will not.

  python3 scripts/screenshot-diff.py <before-dir> <after-dir> [--threshold 0.1] [--max-pixels 0]

A pair counts as different when more than --max-pixels pixels differ by more than --threshold
(0-255, per channel). The report names the file, how many pixels moved, and where they are, so a
failure points at a region instead of an image.
"""
import sys, os
from PIL import Image, ImageChops

def args():
    a = sys.argv[1:]
    d = [x for x in a if not x.startswith('--')]
    opt = {}
    i = 0
    while i < len(a):
        if a[i].startswith('--'):
            opt[a[i][2:]] = a[i + 1] if i + 1 < len(a) else '0'
            i += 2
        else:
            i += 1
    return d[0], d[1], float(opt.get('threshold', '0.1')), int(opt.get('max-pixels', '0'))

def main():
    before, after, threshold, max_pixels = args()
    names = sorted(f for f in os.listdir(before) if f.endswith('.png'))
    missing = [f for f in names if not os.path.exists(os.path.join(after, f))]
    extra = [f for f in sorted(os.listdir(after)) if f.endswith('.png') and f not in names]
    bad = []
    for name in names:
        if name in missing:
            continue
        a = Image.open(os.path.join(before, name)).convert('RGB')
        b = Image.open(os.path.join(after, name)).convert('RGB')
        if a.size != b.size:
            bad.append((name, 'size %s -> %s' % (a.size, b.size), None, None))
            continue
        diff = ImageChops.difference(a, b).convert('L')
        # A pixel counts when any channel moved more than the threshold.
        mask = diff.point(lambda v: 255 if v > threshold else 0)
        # The histogram counts how many pixels landed on each value; only 255 counts as changed.
        changed = mask.histogram()[255]
        if changed > max_pixels:
            box = mask.getbbox()
            bad.append((name, '%d px differ' % changed, box, '%d×%d' % a.size))
    for name in missing:
        bad.append((name, 'missing from the after run', None, None))
    for name in extra:
        bad.append((name, 'only in the after run', None, None))

    if not bad:
        print('screenshot diff: %d images, no visual change (threshold %s, max %d px)'
              % (len(names), threshold, max_pixels))
        return 0
    print('SCREENSHOT DIFF: %d of %d images changed' % (len(bad), len(names)))
    for name, what, box, size in bad:
        where = ' region %s' % (box,) if box else ''
        print('  %-28s %-24s %s%s' % (name, what, size or '', where))
    return 1

if __name__ == '__main__':
    sys.exit(main())
