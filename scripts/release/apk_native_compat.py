"""Fail-closed inspection of APK native libraries; no files are extracted."""
import argparse
import collections
import pathlib
import struct
import zipfile

MACHINES = {'armeabi-v7a': 40, 'arm64-v8a': 183, 'x86': 3, 'x86_64': 62}
REQUIRED_ABIS = frozenset(MACHINES)
REQUIRED_CORE = frozenset({'libhermesvm.so', 'libreactnative.so', 'libc++_shared.so',
                           'libexpo-modules-core.so', 'libfbjni.so'})


def inspect_apk(apk, production=False):
    errors = []
    libraries = collections.defaultdict(set)
    with zipfile.ZipFile(apk) as archive:
        for item in archive.infolist():
            parts = item.filename.split('/')
            if len(parts) != 3 or parts[0] != 'lib' or not parts[2].endswith('.so'):
                continue
            abi, name = parts[1:]
            libraries[abi].add(name)
            try:
                data = archive.read(item)
                if data[:4] != b'\x7fELF' or data[4] not in (1, 2) or data[5] not in (1, 2):
                    raise ValueError('invalid ELF header')
                bits = data[4]
                endian = '<' if data[5] == 1 else '>'
                if bits != (2 if abi in ('arm64-v8a', 'x86_64') else 1):
                    raise ValueError('ELF class does not match ABI')
                machine = struct.unpack_from(endian + 'H', data, 18)[0]
                if MACHINES.get(abi) != machine:
                    raise ValueError('ELF machine does not match ABI')
                phoff = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, 32 if bits == 2 else 28)[0]
                size, count = struct.unpack_from(endian + 'HH', data, 54 if bits == 2 else 42)
                minimum = 56 if bits == 2 else 32
                if size < minimum or not count or phoff + size * count > len(data):
                    raise ValueError('invalid program header table')
                loads = 0
                for index in range(count):
                    offset = phoff + index * size
                    if struct.unpack_from(endian + 'I', data, offset)[0] == 1:
                        loads += 1
                        align = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (48 if bits == 2 else 28))[0]
                        if align < 16384 or align & (align - 1):
                            raise ValueError('PT_LOAD alignment below 16 KiB')
                        file_offset = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (8 if bits == 2 else 4))[0]
                        virtual_address = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (16 if bits == 2 else 8))[0]
                        if file_offset % align != virtual_address % align:
                            raise ValueError('PT_LOAD offset and virtual address are misaligned')
                if not loads:
                    raise ValueError('no loadable segment')
            except (ValueError, IndexError, struct.error, zipfile.BadZipFile) as error:
                errors.append(f'{item.filename}: {error}')
    if not libraries:
        errors.append('APK contains no native shared libraries')
    if production:
        if set(libraries) != REQUIRED_ABIS:
            errors.append('production APK does not contain all required ABIs')
        for abi in REQUIRED_ABIS:
            missing = REQUIRED_CORE - libraries.get(abi, set())
            if missing:
                errors.append(f'{abi} missing core libraries: {", ".join(sorted(missing))}')
    return errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('apk', type=pathlib.Path)
    parser.add_argument('--production', action='store_true')
    args = parser.parse_args()
    try:
        errors = inspect_apk(args.apk, args.production)
    except (OSError, zipfile.BadZipFile) as error:
        parser.exit(1, f'Native compatibility verification failed: {error}\n')
    if errors:
        parser.exit(1, '\n'.join(errors) + '\n')
    if args.production:
        with zipfile.ZipFile(args.apk) as archive:
            present = collections.defaultdict(set)
            for name in archive.namelist():
                parts = name.split('/')
                if len(parts) == 3 and parts[0] == 'lib' and parts[2].endswith('.so'):
                    present[parts[2]].add(parts[1])
            variants = {name: sorted(abis) for name, abis in present.items() if abis != REQUIRED_ABIS}
            if variants:
                print('ABI-specific libraries (review module support):', variants)
    print('Native ELF 16 KiB alignment and ABI checks passed')


if __name__ == '__main__':
    main()
