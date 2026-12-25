"""Offline RM-01 P2.7 ledger for the IDF 5.5.7 Xtensa release configuration."""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from phase2.compare import check, compare, inspect


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path, help='Directory containing D, E and F build directories')
    root = parser.parse_args().root
    builds = {k: inspect(root/k, k != 'D', idf='v5.5.7') for k in 'DEF'}
    d, e, f = builds.values()
    configs = [json.loads((root/k/'config/sdkconfig.json').read_text()) for k in 'DEF']
    check(configs[0] == configs[1] and not configs[1]['SPI_FLASH_ROM_IMPL'], 'D/E configuration')
    check(configs[2]['SPI_FLASH_ROM_IMPL'], 'F ROM disabled')
    diff = {k: [configs[1].get(k), configs[2].get(k)] for k in sorted(configs[1].keys() | configs[2].keys())
            if configs[1].get(k) != configs[2].get(k)}
    check(diff == {'SPI_FLASH_ROM_IMPL': [False, True],
                   'SPI_FLASH_AUTO_SUSPEND': [False, None],
                   'SPI_FLASH_VERIFY_WRITE': [False, None]}, 'Unexpected F configuration changes')
    check(e['version'] == f['version'] and e['executor'] == f['executor'], 'E/F source or executor')
    check(d['version'] == '0.8.0+3ea6306', 'Unexpected D')
    report = dict(builds=builds, config_changes=diff, unit='bytes')
    for before, after in ('DE', 'EF', 'DF'):
        x, y = builds[before], builds[after]
        delta = compare(x, y)
        if before == 'E':
            # Both variants release the same worker stack and TCB.
            delta['estimated_after_idle_reap'] = delta['earlier_heap_start']
        delta['app_growth'] = y['app_bytes'] - x['app_bytes']
        report[before + '_to_' + after] = delta
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
