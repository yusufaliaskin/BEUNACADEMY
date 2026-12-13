import importlib.util
import pathlib
import struct
import tempfile
import unittest
import zipfile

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


def elf_for_abi(abi):
    maker = elf64 if abi in ('arm64-v8a', 'x86_64') else elf32
    return maker(16384, compat.MACHINES[abi])


class NativeCompatibilityTest(unittest.TestCase):
    def check_archive(self, entries, production=False):
        with tempfile.TemporaryDirectory() as directory:
            apk = pathlib.Path(directory) / 'test.apk'
            with zipfile.ZipFile(apk, 'w') as archive:
                for name, data in entries.items():
                    archive.writestr(name, data)
            return compat.inspect_apk(apk, production)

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
        self.assertEqual(self.check_archive(entries, True), [])


if __name__ == '__main__':
    unittest.main()
