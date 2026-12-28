"""Check the emitted Web directory and the firmware build's www mapping."""
import argparse
import gzip
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ESSENTIAL = ('index.html', 'css/style.css', 'js/dragSort.js', 'js/workbench.js', 'css/glass.css', 'js/controllers.js', 'js/api.js',
             'js/router.js', 'js/terminal.js', 'js/lang/en-US.js', 'js/lang/zh-CN.js',
             'vendor/xterm/xterm.min.js', 'vendor/xterm/fit.min.js', 'vendor/xterm/xterm.css')


def check_build(build):
    build = Path(build).resolve()
    www = build / 'www.bin'
    if not www.is_file() or not www.stat().st_size:
        raise ValueError('This build did not generate www.bin')
    files = json.loads((build / 'flasher_args.json').read_text())['flash_files']
    if not any(int(addr, 0) == 0x6A0000 and (build / path).resolve() == www for addr, path in files.items()):
        raise ValueError('This build does not flash its www.bin')
    print('PASS same-build www.bin and flasher mapping')


def check_staging(optimized, staged):
    """Verify every selected file, including fonts, icons and vendor licenses."""
    expected = {p.relative_to(optimized) for p in optimized.rglob('*')
                if p.is_file() and not Path(str(p) + '.gz').is_file()}
    actual = {p.relative_to(staged) for p in staged.rglob('*') if p.is_file()}
    if not expected or actual != expected:
        raise ValueError(f'SPIFFS file set differs: {sorted(actual ^ expected)}')
    for name in expected:
        if (optimized / name).read_bytes() != (staged / name).read_bytes():
            raise ValueError(f'SPIFFS content differs: {name}')
    print(f'PASS {len(actual)} SPIFFS files, one representation per resource')


def check_image(build):
    web = build / 'esp-idf/ts_webui'
    staged = web / 'web_spiffs'
    check_staging(web / 'web_optimized', staged)
    # Local artifact inspection can run outside an activated ESP-IDF shell.
    # CI exports IDF_PATH and must always verify the final image byte for byte.
    if not os.environ.get('IDF_PATH'):
        if os.environ.get('CI'):
            raise ValueError('Set IDF_PATH to reproduce www.bin')
        print('SKIP www.bin reconstruction (activate ESP-IDF to verify binary equality)')
        return False
    generator = Path(os.environ['IDF_PATH']) / 'components/spiffs/spiffsgen.py'
    with tempfile.TemporaryDirectory() as tmp:
        image = Path(tmp) / 'www.bin'
        subprocess.run([sys.executable, str(generator), '0x300000', str(staged), str(image),
                        '--page-size=256', '--obj-name-len=32', '--meta-len=4',
                        '--use-magic', '--use-magic-len'], check=True)
        if image.read_bytes() != (build / 'www.bin').read_bytes():
            raise ValueError('www.bin differs from the verified SPIFFS directory')
    print('PASS byte-identical www.bin reconstruction')
    return True


def check_web(root):
    """Check either the paired optimization output or a gzip-only image tree."""
    root = Path(root)
    paired = (root / 'index.html').is_file()
    resources = {p for p in root.rglob('*') if p.is_file() and p.suffix in ('.js', '.css', '.html')}
    resources.update(root / name for name in ESSENTIAL)
    resources.update(p.with_suffix('') for p in root.rglob('*.gz'))
    for resource in sorted(resources):
        packed = Path(str(resource) + '.gz')
        if not packed.is_file():
            raise ValueError(f'Missing required gzip: {packed.relative_to(root)}')
        content = gzip.decompress(packed.read_bytes())
        if paired:
            if not resource.is_file():
                raise ValueError(f'Gzip has no source: {packed.relative_to(root)}')
            if content != resource.read_bytes():
                raise ValueError(f'Gzip differs from built resource: {resource.relative_to(root)}')
        elif resource.exists():
            raise ValueError(f'Duplicate SPIFFS resource: {resource.relative_to(root)}')
        if resource.suffix == '.js':
            subprocess.run(['node', '--check', '-'], input=content, check=True, capture_output=True)
    print(f'PASS {len(resources)} gzip resources: integrity and JavaScript syntax')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--build-dir', type=Path)
    mode.add_argument('--web-root', type=Path)
    args = parser.parse_args()
    if args.build_dir:
        check_build(args.build_dir)
        check_image(args.build_dir)
    else:
        check_web(args.web_root)


if __name__ == '__main__':
    main()
