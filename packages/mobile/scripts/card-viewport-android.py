"""Native regression: an overflow swipe must not move the outer card pager.

Prepare a long reading card at 360x700 / system font_scale=1.5, at its top.
Run with --serial emulator-N --output /new/evidence/directory. This performs
one swipe and captures real Android XML/PNGs. --compare BEFORE.xml AFTER.xml
checks preserved captures without touching a device.
"""
import argparse
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def nodes(path):
    return list(ET.parse(path).iter('node'))


def find(tree, identity):
    found = [n for n in tree if n.get('resource-id') == identity]
    assert len(found) == 1, f'{identity}: expected one visible page, found {len(found)}'
    return found[0]


def rect(node):
    return tuple(map(int, re.findall(r'\d+', node.get('bounds'))))


def verify(before, after):
    old, new = nodes(before), nodes(after)
    for identity in ['reading-viewport', 'reading-header', 'reading-scroll', 'reading-footer']:
        assert rect(find(old, identity)) == rect(find(new, identity)), f'{identity} moved during text scroll'
    body = find(old, 'reading-body').get('text')
    assert body == find(new, 'reading-body').get('text'), 'Swipe advanced or replaced lesson copy'
    old_choices = [n.get('content-desc') for n in old if '; Next card.' in n.get('content-desc', '')]
    new_choices = [n.get('content-desc') for n in new if '; Next card.' in n.get('content-desc', '')]
    # The next control may be fully outside the initial viewport.
    if old_choices:
        assert old_choices == new_choices, 'Swipe advanced the next/progress counter'
    assert len(new_choices) == 1, 'Next control is not reachable after the overflow swipe'
    scroll, choice = rect(find(new, 'reading-scroll')), rect(find(new, 'next-progress'))
    assert scroll[1] <= choice[1] < choice[3] <= scroll[3], 'Next/progress remains clipped'
    print('PASS: text scroll reaches next control; one page, fixed header/footer and unchanged copy')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compare', nargs=2, type=Path)
    parser.add_argument('--serial')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.compare:
        verify(*args.compare)
    else:
        assert args.serial and args.output, 'Provide an explicit owned device and new output directory'
        args.output.mkdir(parents=True, exist_ok=False)
        adb = ['adb', '-s', args.serial]

        def run(*command):
            return subprocess.check_output(adb + list(command), timeout=60)

        def capture(name):
            remote = '/sdcard/card-viewport-regression.xml'
            run('shell', 'uiautomator', 'dump', remote)
            (args.output / f'{name}.xml').write_bytes(run('exec-out', 'cat', remote))
            (args.output / f'{name}.png').write_bytes(run('exec-out', 'screencap', '-p'))

        capture('before')
        x, y, right, bottom = rect(find(nodes(args.output / 'before.xml'), 'reading-scroll'))
        assert bottom - y > 160
        run('shell', 'input', 'swipe', str((x + right) // 2), str(bottom - 60),
            str((x + right) // 2), str(y + 60), '700')
        time.sleep(2)
        capture('after')
        verify(args.output / 'before.xml', args.output / 'after.xml')
