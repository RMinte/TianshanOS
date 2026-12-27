"""Check the actual W5500 socket-0 register addresses in the linked IDF APP."""
import struct
import sys

from elftools.elf.elffile import ELFFile


def check(path):
    with open(path, "rb") as stream:
        elf = ELFFile(stream)
        ops, = elf.get_section_by_name(".symtab").get_symbol_by_name("w5500_ops")
        section = elf.get_section(ops["st_shndx"])
        offset = ops["st_value"] - section["sh_addr"]
        # wiznet_common 1.1.0: six uint32_t translation entries, then CR, SR, IR.
        addresses = struct.unpack_from("<III", section.data(), offset + 6 * 4)
        # W5500 socket register block 0 (BSB=1), offset in the top 16 bits.
        if addresses != (0x00010008, 0x00030008, 0x00020008):
            raise SystemExit(f"Unexpected Sn_CR/Sn_SR/Sn_IR: {tuple(map(hex, addresses))}")
        print("PASS W5500 socket 0 CR/SR/IR")


if __name__ == "__main__":
    check(sys.argv[1])
