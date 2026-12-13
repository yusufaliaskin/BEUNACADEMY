import importlib.util
import json
import pathlib
import struct
import tempfile
import unittest
import zipfile
import zlib


def write_archive(path, entries, align=True):
    """Write a STORED zip whose local file data starts on 16 KiB boundaries (like zipalign -P 16)."""
    central = []
    offset = 0
    with open(path, 'wb') as stream:
        for name, data in entries.items():
            encoded = name.encode('utf-8')
            padding = b''
            if align:
                data_offset = offset + 30 + len(encoded)
                padding = b'\x00' * ((-data_offset) % 16384)
            crc = zlib.crc32(data) & 0xffffffff
            header = struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, 0, 0, 0, 0, crc, len(data), len(data),
                                 len(encoded), len(padding))
            stream.write(header + encoded + padding + data)
            central.append((encoded, crc, len(data), offset))
            offset += 30 + len(encoded) + len(padding) + len(data)
        directory_offset = offset
        for encoded, crc, size, local_offset in central:
            stream.write(struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, 0, 0, 0, 0, crc, size, size,
                                     len(encoded), 0, 0, 0, 0, 0, local_offset) + encoded)
            offset += 46 + len(encoded)
        stream.write(struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(central), len(central),
                                 offset - directory_offset, directory_offset, 0))

MODULE = pathlib.Path(__file__).resolve().parents[2] / 'scripts/release/apk_native_compat.py'
spec = importlib.util.spec_from_file_location('apk_native_compat', MODULE)
compat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compat)


def elf64(alignment, machine=183):
    data = bytearray(120)
    data[:6] = b'\x7fELF\x02\x01'
    struct.pack_into('<H', data, 18, machine)
    struct.pack_into('<Q', data, 32, 64)
    struct.pack_into('<HH', data, 54, 56, 1)
    struct.pack_into('<I', data, 64, 1)
    struct.pack_into('<Q', data, 112, alignment)
    return data


def elf32(alignment, machine):
    data = bytearray(84)
    data[:6] = b'\x7fELF\x01\x01'
    struct.pack_into('<H', data, 18, machine)
    struct.pack_into('<I', data, 28, 52)
    struct.pack_into('<HH', data, 42, 32, 1)
    struct.pack_into('<I', data, 52, 1)
    struct.pack_into('<I', data, 80, alignment)
    return data


def elf_for_abi(abi, alignment=16384):
    maker = elf64 if abi in ('arm64-v8a', 'x86_64') else elf32
    return maker(alignment, compat.MACHINES[abi])


def universal_entries(extra=None):
    entries = {
        f'lib/{abi}/{name}': elf_for_abi(abi)
        for abi in compat.DEFAULT_ABIS
        for name in compat.REQUIRED_CORE
    }
    entries.update(extra or {})
    return entries


class NativeCompatibilityTest(unittest.TestCase):
    def check_archive(self, entries, production=False, align=True, **kwargs):
        with tempfile.TemporaryDirectory() as directory:
            apk = pathlib.Path(directory) / 'test.apk'
            write_archive(apk, entries, align=align)
            return compat.inspect_apk(apk, production, **kwargs)

    def test_qa_arm64_aligned_is_accepted(self):
        self.assertEqual(self.check_archive({'lib/arm64-v8a/libfoo.so': elf64(16384)}), [])

    def test_small_alignment_is_rejected(self):
        self.assertTrue(self.check_archive({'lib/arm64-v8a/libfoo.so': elf64(4096)}))

    def test_production_partial_abi_and_missing_library_are_rejected(self):
        self.assertTrue(self.check_archive({'lib/arm64-v8a/libfoo.so': elf64(16384)}, True))
        entries = {f'lib/{abi}/{name}': elf_for_abi(abi) for abi in compat.REQUIRED_ABIS for name in compat.REQUIRED_CORE}
        missing = dict(entries)
        missing.pop(f'lib/x86/{next(iter(compat.REQUIRED_CORE))}')
        self.assertTrue(self.check_archive(missing, True))
        entries['lib/arm64-v8a/liboptional.so'] = elf64(16384)
        # Universal packaging is fail-closed: a library present in one ABI must ship in all.
        self.assertTrue(self.check_archive(entries, True))

    # --- V13-A02: four-ABI universal QA builds -------------------------------

    def test_four_abi_universal_archive_passes(self):
        entries = universal_entries({'lib/arm64-v8a/liboptional.so': elf64(16384)})
        entries.update({f'lib/{abi}/liboptional.so': elf_for_abi(abi) for abi in compat.DEFAULT_ABIS})
        self.assertEqual(self.check_archive(entries, required_abis=list(compat.DEFAULT_ABIS)), [])

    def test_missing_abi_is_reported_not_silently_green(self):
        entries = universal_entries()
        for name in list(entries):
            if name.startswith('lib/x86/'):
                entries.pop(name)
        errors = self.check_archive(entries, required_abis=list(compat.DEFAULT_ABIS))
        self.assertTrue(any('missing ABI' in error and 'x86' in error for error in errors), errors)

    def test_abi_specific_library_is_fail_closed(self):
        entries = universal_entries({'lib/arm64-v8a/libonly64.so': elf64(16384)})
        errors = self.check_archive(entries, required_abis=list(compat.DEFAULT_ABIS))
        self.assertTrue(any('libonly64.so' in error and 'ABI-specific' in error for error in errors), errors)

    def test_missing_core_library_per_abi_is_rejected(self):
        entries = universal_entries()
        entries.pop('lib/armeabi-v7a/libfbjni.so')
        errors = self.check_archive(entries, required_abis=list(compat.DEFAULT_ABIS))
        self.assertTrue(any('armeabi-v7a missing core libraries' in error for error in errors), errors)

    def test_extra_abi_is_rejected_in_universal_mode(self):
        entries = universal_entries({'lib/riscv64/libfoo.so': elf_for_abi('arm64-v8a')})
        errors = self.check_archive(entries, required_abis=['arm64-v8a'])
        self.assertTrue(any('unexpected ABI' in error for error in errors), errors)

    def test_split_packaging_accepts_single_abi_and_rejects_multi(self):
        single = {f'lib/arm64-v8a/{name}': elf_for_abi('arm64-v8a') for name in compat.REQUIRED_CORE}
        self.assertEqual(
            self.check_archive(single, required_abis=['arm64-v8a'], packaging='split'), [],
        )
        errors = self.check_archive(universal_entries(), required_abis=list(compat.DEFAULT_ABIS), packaging='split')
        self.assertTrue(any('split packaging requires exactly one ABI' in error for error in errors), errors)

    def test_zip_alignment_helper_rejects_compressed_or_misaligned_entries(self):
        aligned = compat.check_zip_alignment([
            ('lib/arm64-v8a/libok.so', zipfile.ZIP_STORED, 16384 * 3),
        ])
        self.assertEqual(aligned, [])
        compressed = compat.check_zip_alignment([
            ('lib/arm64-v8a/libbad.so', zipfile.ZIP_DEFLATED, 16384 * 3),
        ])
        self.assertTrue(any('compressed' in error for error in compressed), compressed)
        misaligned = compat.check_zip_alignment([
            ('lib/arm64-v8a/libbad.so', zipfile.ZIP_STORED, 16384 * 3 + 16),
        ])
        self.assertTrue(any('not 16 KiB aligned' in error for error in misaligned), misaligned)

    def test_unaligned_zip_entries_are_rejected(self):
        errors = self.check_archive({'lib/arm64-v8a/libfoo.so': elf64(16384)}, align=False)
        self.assertTrue(any('not 16 KiB aligned' in error for error in errors), errors)

    def test_report_matches_expected_abi_sets(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = pathlib.Path(directory) / 'test.apk'
            write_archive(apk, universal_entries())
            report = compat.inspect_apk_report(apk, required_abis=list(compat.DEFAULT_ABIS))
        self.assertEqual(report['packaging'], 'universal')
        self.assertEqual(sorted(report['abis']), sorted(compat.DEFAULT_ABIS))
        for abi in compat.DEFAULT_ABIS:
            self.assertTrue(report['perAbi'][abi]['present'])
            self.assertEqual(report['perAbi'][abi]['errors'], [])

    # --- V13-A02: canonical ABI contract -------------------------------------

    def write_contract(self, directory, **overrides):
        contract = {
            'schemaVersion': 1,
            'packaging': 'universal',
            'abis': list(compat.DEFAULT_ABIS),
            'coreLibraries': sorted(compat.REQUIRED_CORE),
            'libraryAbiOverrides': {},
        }
        contract.update(overrides)
        path = pathlib.Path(directory) / 'contract.json'
        path.write_text(json.dumps(contract), encoding='utf-8')
        return path

    def test_repo_contract_declares_four_abi_universal_build(self):
        path = pathlib.Path(__file__).resolve().parents[2] / 'scripts/android/native-abi-contract.json'
        contract = compat.load_contract(path)
        self.assertEqual(contract['packaging'], 'universal')
        self.assertEqual(sorted(contract['abis']), sorted(compat.DEFAULT_ABIS))
        self.assertTrue(compat.REQUIRED_CORE <= contract['core'])
        # An override is an exception granted on upstream evidence; none is granted yet.
        self.assertEqual(contract['overrides'], {})

    def test_contract_rejects_unusable_contracts(self):
        with tempfile.TemporaryDirectory() as directory:
            for name, kwargs in (
                ('no ABIs', {'abis': []}),
                ('unknown ABI', {'abis': ['arm64-v8a', 'riscv64']}),
                ('duplicate ABI', {'abis': ['arm64-v8a', 'arm64-v8a']}),
                ('unknown packaging', {'packaging': 'app-bundle'}),
                ('core overridden downward', {'coreLibraries': ['libhermesvm.so']}),
                ('override outside contract', {'libraryAbiOverrides': {'libx.so': ['mips']}}),
                ('empty override', {'libraryAbiOverrides': {'libx.so': []}}),
                ('override waives core', {'libraryAbiOverrides': {'libfbjni.so': ['arm64-v8a']}}),
            ):
                path = self.write_contract(directory, **kwargs)
                with self.assertRaises(ValueError, msg=name):
                    compat.load_contract(path)

    def test_contract_override_is_honoured_and_fail_closed_for_other_abis(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = pathlib.Path(directory) / 'test.apk'
            entries = universal_entries()
            entries.update({f'lib/{abi}/libsingle.so': elf_for_abi(abi)
                            for abi in compat.DEFAULT_ABIS})
            for abi in ('armeabi-v7a', 'x86', 'x86_64'):
                entries.pop(f'lib/{abi}/libsingle.so')
            write_archive(apk, entries)
            contract = self.write_contract(
                directory, libraryAbiOverrides={'libsingle.so': ['arm64-v8a']})
            loaded = compat.load_contract(contract)
            self.assertEqual(
                compat.inspect_apk(apk, required_abis=loaded['abis'], packaging=loaded['packaging'],
                                   required_core=loaded['core'], library_overrides=loaded['overrides']),
                [],
            )
            # Drift the other way: the binary appears in an ABI the contract excludes.
            entries[f'lib/x86/libsingle.so'] = elf_for_abi('x86')
            write_archive(apk, entries)
            errors = compat.inspect_apk(apk, required_abis=loaded['abis'], packaging=loaded['packaging'],
                                        required_core=loaded['core'], library_overrides=loaded['overrides'])
            self.assertTrue(any('libsingle.so' in error and 'does not declare' in error
                                for error in errors), errors)
            # And a declared ABI whose library was dropped by the build.
            entries.pop('lib/arm64-v8a/libsingle.so')
            entries['lib/armeabi-v7a/libsingle.so'] = elf_for_abi('armeabi-v7a')
            loaded = compat.load_contract(
                self.write_contract(directory,
                                    libraryAbiOverrides={'libsingle.so': ['arm64-v8a', 'armeabi-v7a']}))
            write_archive(apk, entries)
            errors = compat.inspect_apk(apk, required_abis=loaded['abis'], packaging=loaded['packaging'],
                                        required_core=loaded['core'], library_overrides=loaded['overrides'])
            self.assertTrue(any('libsingle.so' in error and 'absent from: arm64-v8a' in error
                                for error in errors), errors)

    def test_missing_abi_does_not_emit_per_library_noise(self):
        entries = universal_entries()
        for name in list(entries):
            if name.startswith('lib/x86_64/'):
                entries.pop(name)
        with tempfile.TemporaryDirectory() as directory:
            apk = pathlib.Path(directory) / 'test.apk'
            write_archive(apk, entries)
            errors = compat.inspect_apk(apk, required_abis=list(compat.DEFAULT_ABIS))
        self.assertIn('missing ABI: x86_64', errors)
        self.assertFalse([e for e in errors if 'ABI-specific library' in e], errors)
        self.assertEqual(errors, ['missing ABI: x86_64'])

    def test_contract_core_library_drop_is_rejected_per_abi(self):
        entries = universal_entries()
        entries.pop('lib/x86/libexpo-modules-core.so')
        with tempfile.TemporaryDirectory() as directory:
            contract = self.write_contract(directory)
            loaded = compat.load_contract(contract)
            apk = pathlib.Path(directory) / 'test.apk'
            write_archive(apk, entries)
            errors = compat.inspect_apk(apk, required_abis=loaded['abis'], packaging=loaded['packaging'],
                                        required_core=loaded['core'], library_overrides=loaded['overrides'])
        self.assertTrue(any('x86 missing core libraries' in e for e in errors), errors)

    # --- V13-A02: per-ABI page alignment (16 KiB applies to 64-bit ABIs) ------

    def test_sixteen_kib_rule_applies_to_64_bit_abis(self):
        for abi in ('arm64-v8a', 'x86_64'):
            self.assertEqual(compat._elf_error(elf_for_abi(abi, 16384), abi), None, abi)
            self.assertEqual(compat._elf_error(elf_for_abi(abi, 4096), abi),
                             'PT_LOAD alignment below 16 KiB', abi)

    def test_32_bit_abis_require_four_kib_not_sixteen(self):
        # Real upstream evidence: React Native / Fresco / fbjni armeabi-v7a and x86 libraries
        # ship PT_LOAD align=4096, and 32-bit code cannot be loaded on a 16 KiB page device.
        for abi in ('armeabi-v7a', 'x86'):
            self.assertEqual(compat._elf_error(elf_for_abi(abi, 4096), abi), None, abi)
            self.assertEqual(compat._elf_error(elf_for_abi(abi, 1024), abi),
                             'PT_LOAD alignment below 4 KiB', abi)
            self.assertEqual(compat.PAGE_ALIGNMENT[abi], 4096, abi)
        for abi in ('arm64-v8a', 'x86_64'):
            self.assertEqual(compat.PAGE_ALIGNMENT[abi], 16384, abi)

    def test_zip_alignment_follows_the_abi_page_size(self):
        self.assertEqual(compat.check_zip_alignment(
            [('lib/armeabi-v7a/libfoo.so', zipfile.ZIP_STORED, 4096 * 7)]), [])
        self.assertTrue(compat.check_zip_alignment(
            [('lib/armeabi-v7a/libfoo.so', zipfile.ZIP_STORED, 1024 * 7)]))
        self.assertEqual(compat.check_zip_alignment(
            [('lib/arm64-v8a/libfoo.so', zipfile.ZIP_STORED, 16384 * 3)]), [])
        self.assertTrue(compat.check_zip_alignment(
            [('lib/arm64-v8a/libfoo.so', zipfile.ZIP_STORED, 4096 * 3)]))

    def test_four_abi_archive_with_4kib_32_bit_entries_passes(self):
        entries = {}
        for abi in compat.DEFAULT_ABIS:
            for name in compat.REQUIRED_CORE:
                entries[f'lib/{abi}/{name}'] = elf_for_abi(abi, compat.PAGE_ALIGNMENT[abi])
        self.assertEqual(self.check_archive(entries, required_abis=list(compat.DEFAULT_ABIS)), [])


if __name__ == '__main__':
    unittest.main()
