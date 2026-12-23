# Draws every icon size from the vector sources: `python scripts/icons.py` (needs `npm ci`).
# 16-24 px come from icon-small.svg (bigger mark), the rest from icon.svg.
import pathlib, shutil, struct, subprocess, tempfile

icons = pathlib.Path(__file__).resolve().parent.parent / 'src-tauri' / 'icons'
npx = shutil.which('npx')


def render(source, sizes, out):
    subprocess.run([npx, 'tauri', 'icon', str(icons / source), '-o', str(out), '-p', ','.join(map(str, sizes))], check=True, cwd=icons.parent.parent)
    return {n: (out / f'{n}x{n}.png').read_bytes() for n in sizes}


with tempfile.TemporaryDirectory() as tmp:
    png = render('icon-small.svg', [16, 20, 24], pathlib.Path(tmp, 'small'))
    png |= render('icon.svg', [32, 40, 48, 64, 128, 256, 512], pathlib.Path(tmp, 'large'))

for name, size in [('32x32.png', 32), ('128x128.png', 128), ('128x128@2x.png', 256), ('icon.png', 512),
                   ('tray-16.png', 16), ('tray-20.png', 20), ('tray-24.png', 24), ('tray-32.png', 32)]:
    (icons / name).write_bytes(png[size])

# An .ico with PNG entries.
sizes = [16, 20, 24, 32, 40, 48, 64, 256]
offset = 6 + 16 * len(sizes)
entries = b''
for n in sizes:
    entries += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(png[n]), offset)
    offset += len(png[n])
(icons / 'icon.ico').write_bytes(struct.pack('<HHH', 0, 1, len(sizes)) + entries + b''.join(png[n] for n in sizes))
