"""Offline RM-01 P2 ledger for the IDF 5.5.2 Xtensa release configuration."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

from elftools.elf.elffile import ELFFile

SECTIONS = ('.dram0.data', '.dram0.bss', '.iram0.text', '.iram0.text_end',
            '.iram0.vectors', '.ext_ram.bss', '.flash.text', '.flash.rodata')
TYPES = {'tasks.c': ('TCB_t', 'StaticTask_t'),
         'ts_action_manager.c': ('ts_action_queue_entry_t', 'ts_action_result_t',
                                 'ts_ssh_command_config_t', 'ts_action_ssh_host_t'),
         'ts_source_manager.c': ('sio_connection_t',), 'ts_led_driver.c': ('pt18_spi',)}
ROM_FLAG = '#define CONFIG_SPI_FLASH_ROM_IMPL 1'


def check(ok, detail):
    if not ok:
        raise ValueError(detail)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sizes(elf):
    result = {}
    for cu in elf.get_dwarf_info().iter_CUs():
        unit = cu.get_top_DIE()
        if 'DW_AT_name' not in unit.attributes:
            continue
        wanted = TYPES.get(Path(unit.attributes['DW_AT_name'].value.decode()).name)
        if not wanted:
            continue
        for die in unit.iter_children():
            if 'DW_AT_name' not in die.attributes:
                continue
            name = die.attributes['DW_AT_name'].value.decode()
            if name not in wanted:
                continue
            while die.tag == 'DW_TAG_typedef':
                die = die.get_DIE_from_attribute('DW_AT_type')
            if 'DW_AT_byte_size' in die.attributes:
                result[name] = die.attributes['DW_AT_byte_size'].value
    check(set(result) == set().union(*TYPES.values()), f'Incomplete DWARF sizes: {result}')
    return result


def action(build, candidate):
    """Read the task creation argument and frame sizes, including GCC split functions."""
    obj, = (build / 'esp-idf/ts_automation').rglob('ts_action_manager.c.obj')
    dump = re.search(r'^CMAKE_OBJDUMP:FILEPATH=(.+)$', (build / 'CMakeCache.txt').read_text(), re.M)[1]
    asm = subprocess.check_output([dump, '-dr', obj], text=True)
    owner = 'ensure_executor_locked' if candidate else 'ts_action_manager_init'
    call = 'xTaskCreatePinnedToCore' + ('' if candidate else 'WithCaps')
    check(f'<{owner}>:\n' in asm, f'Missing creation site {owner} in {build}')
    body = asm.split(f'<{owner}>:\n', 1)[1].split('Disassembly of section', 1)[0]
    site = re.search(r'R_XTENSA_ASM_EXPAND\s+' + call + r'\s', body)
    check(site, f'Missing {call}')
    # Xtensa windowed ABI, third argument (stack bytes) in a12 before call8.
    before = body[:site.start()]
    loads = re.findall(r'l32r\s+a12,[^\n]*\n[^\n]*\.literal\.' + owner + r'\+(0x[0-9a-f]+)', before)
    check(loads, f'Missing stack literal for {owner}')
    offset = int(loads[-1], 16)
    with obj.open('rb') as stream:
        pool = ELFFile(stream).get_section_by_name('.literal.' + owner).data()
    request = int.from_bytes(pool[offset:offset+4], 'little')
    check(request == (15104 if candidate else 16384), f'Unexpected stack request {request}')
    frames = {name.split('$')[0]: int(n, 0) for name, n in re.findall(
        r'^0+ <([^>]+)>:\n\s*0:\s+\w+\s+entry\s+a1, (0x[\da-f]+|\d+)', asm, re.M)}
    common = ['action_executor_task'] + (['execute_entry'] if candidate else [])
    dispatch = common + ['execute_action_internal']
    paths = {'dispatch': common, 'led_gpio_webhook': dispatch,
             'cli': dispatch + (['exec_cli_bound'] if candidate else []),
             'inline_ssh': dispatch + (['exec_ssh_bound'] if candidate else []),
             'saved_ssh': dispatch + ['exec_ssh_ref_bound']}
    # Only these direct prefixes are budgeted. No inference about the stack
    # used by a callee, indirect callbacks or per-task historical high water.
    for path in paths.values():
        for parent, child in zip(path, path[1:]):
            section = re.search(r'^0+ <' + parent + r'[^>]*>:\n(.*?)(?:\nDisassembly|\Z)', asm, re.M | re.S)
            check(section and child in section[1], f'Check compiler call edge {parent} -> {child}')
    return dict(stack_request=request, create=call,
                frames={name: frames[name] for name in sorted(set().union(*paths.values()))},
                prefixes={k: sum(frames[f] for f in path) for k, path in paths.items()})


def inspect(build, candidate, *, idf='v5.5.2'):
    desc = json.loads((build / 'project_description.json').read_text())
    check((desc['target'], desc['git_revision'], desc['app_elf']) ==
          ('esp32s3', idf, 'TianShanOS.elf'), 'Wrong target or SDK')
    flags, = [x['command'] for x in json.loads((build / 'compile_commands.json').read_text())
              if x['file'].endswith('/ts_action_manager.c')]
    check(re.findall(r' -O\w+', flags) == [' -O2'], 'Expected -O2')
    artifacts = ['TianShanOS.bin', 'www.bin', 'TianShanOS.elf', 'TianShanOS.map',
                 'partition_table/partition-table.bin', 'config/sdkconfig.h', 'security-build.json']
    result = dict(version=desc['project_version'], idf=desc['git_revision'], target=desc['target'],
                  sha256={name: digest(build / name) for name in artifacts},
                  app_bytes=(build / 'TianShanOS.bin').stat().st_size,
                  executor=action(build, candidate))
    link = (build / 'TianShanOS.map').read_text()
    with (build / 'TianShanOS.elf').open('rb') as stream:
        elf = ELFFile(stream)
        check(elf.elfclass == 32 and elf['e_machine'] == 'EM_XTENSA', 'Wrong ELF')
        syms = elf.get_section_by_name('.symtab')
        sections = {k: elf.get_section_by_name(k)['sh_size'] for k in SECTIONS}
        for name, size in sections.items():
            row = re.search('^' + re.escape(name) + r'\s+0x[\da-f]+\s+(0x[\da-f]+)', link, re.M)
            check(row and int(row[1], 16) == size, f'MAP / ELF mismatch {name}')
        heap = syms.get_symbol_by_name('_heap_start')[0]['st_value']
        check(f'0x{heap:x}' == re.search(r'(0x[\da-f]+)\s+_heap_start = ', link)[1], 'Heap mismatch')
        data = sections['.dram0.data'] + sections['.dram0.bss']
        shared = sections['.iram0.text'] + sections['.iram0.vectors'] - 16384
        result.update(sections=sections, heap_start=hex(heap), internal_static_data=data,
                      shared_text=shared, diram=data+shared, sizes=sizes(elf))
        check(result['sizes']['TCB_t'] == result['sizes']['StaticTask_t'], 'TCB mismatch')
        for name in ['s_action_queue_struct', 's_capture_lock', 's_sio_ctx', 's_console', 's_exec_owner']:
            symbol, = syms.get_symbol_by_name(name)
            check(elf.get_section(symbol['st_shndx']).name.startswith('.dram0.'), name)
        store, = syms.get_symbol_by_name('s_action_queue_storage')
        check(store['st_size'] == 16 * result['sizes']['ts_action_queue_entry_t'], 'Queue capacity')
        if candidate:
            for name in ['s_status', 's_connections', 's_rule_ctx', 's_capture', 's_raw_cmdline']:
                symbol, = syms.get_symbol_by_name(name)
                check(elf.get_section(symbol['st_shndx']).name == '.ext_ram.bss', name)
            for name in ['s_strings_en', 's_strings_zh_cn', 's_string_tables']:
                symbol, = syms.get_symbol_by_name(name)
                check(elf.get_section(symbol['st_shndx']).name == '.flash.rodata', name)
            slots, = syms.get_symbol_by_name('s_connections')
            check(slots['st_size'] == 16 * result['sizes']['sio_connection_t'], 'Connection capacity')
    return result


def compare(b, c):
    check(b['sizes'] == c['sizes'], 'Unexpected ABI change')
    for name in ('www.bin', 'partition_table/partition-table.bin', 'security-build.json'):
        check(b['sha256'][name] == c['sha256'][name], f'Different {name}')
    be, ce = b['executor'], c['executor']
    cut = be['stack_request'] - ce['stack_request']
    headroom = {k: v - ce['prefixes'][k] - cut for k, v in be['prefixes'].items()}
    check(min(headroom.values()) >= 0, 'Stack cut exceeds eliminated frames')
    static = int(b['heap_start'], 16) - int(c['heap_start'], 16)
    return dict(earlier_heap_start=static, external_bss_growth=c['sections']['.ext_ram.bss']-b['sections']['.ext_ram.bss'],
                executor_stack_cut=cut, prefix_margin_change=headroom,
                estimated_while_running=static+cut,
                estimated_after_idle_reap=static+be['stack_request']+b['sizes']['StaticTask_t'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('--p15', type=Path, help='P1.5 verify.py --full output')
    parser.add_argument('--observed-b', type=Path, help='Local IDF build used for the P1.5 B run')
    parser.add_argument('--rom', type=Path, help='Separate compile-only ROM experiment')
    args = parser.parse_args()
    b, c = inspect(args.baseline, False), inspect(args.candidate, True)
    check(b['version'] in ('0.8.0+ea22d34', '0.8.0+0642ca2'), 'Unexpected B')
    check(b['sha256']['config/sdkconfig.h'] == c['sha256']['config/sdkconfig.h'], 'Config mismatch')
    out = dict(unit='bytes', device_C=None, B=b, C=c, B_to_C=compare(b, c))
    if args.observed_b:
        old = inspect(args.observed_b, False)
        check(old['sha256']['TianShanOS.bin'] ==
              '02eb28ffae9e05d125a2a1881a6a5aa7adee2b5c5c5592275a922a5b4bd678a1',
              'Mismatch against P1.5 local/B.json')
        for k in ('sizes', 'heap_start', 'executor', 'diram', 'internal_static_data'):
            check(old[k] == b[k], f'B layout differs: {k}')
        for k in ('www.bin', 'config/sdkconfig.h', 'partition_table/partition-table.bin'):
            check(old['sha256'][k] == b['sha256'][k], f'B file differs: {k}')
        out['observed_B'] = old
    if args.rom:
        def config(path):
            return set((path / 'config/sdkconfig.h').read_text().splitlines())
        check(config(args.rom) == config(args.candidate) | {ROM_FLAG}, 'Unexpected ROM config')
        other = inspect(args.rom, True)
        check(other['version'] == c['version'], 'ROM build source version mismatch')
        out.update(ROM_experiment=other, B_to_ROM_experiment=compare(b, other))
    if args.p15:
        p15 = json.loads(args.p15.read_text())
        out['p15_sha256'] = digest(args.p15)
        out['A_to_C_estimates'] = {}
        for scene in ['gif', 'static', 'breathing', 'fire']:
            pair = p15['pairs'][scene]
            a, old = [p15['windows'][f'{label}-{scene}'] for label in 'AB']
            check(pair['valid'] and a['version']=='0.8.0+186537c' and old['version']=='0.8.0+0642ca2',
                  f'Invalid reference {scene}')
            delta = old['internal_free']['median'] - a['internal_free']['median']
            check(delta == pair['delta_bytes']['internal_free'], 'Reference delta mismatch')
            out['A_to_C_estimates'][scene] = dict(
                measured_A_to_B=delta,
                worker_running=delta+out['B_to_C']['estimated_while_running'],
                worker_reaped=delta+out['B_to_C']['estimated_after_idle_reap'])
    print(json.dumps(out, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()
