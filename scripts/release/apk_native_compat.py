"""Fail-closed inspection of APK native libraries; no files are extracted."""
import argparse
import collections
import json
import pathlib
import struct
import zipfile

MACHINES = {'armeabi-v7a': 40, 'arm64-v8a': 183, 'x86': 3, 'x86_64': 62}
# Android's 16 KiB page-size requirement (mandatory for apps using 64-bit libraries on
# 16 KiB devices) applies to the 64-bit ABIs. 32-bit code cannot be loaded on a 16 KiB
# page device at all, and upstream React Native / Fresco / fbjni armeabi-v7a and x86
# libraries are built with PT_LOAD align=4096 (measured on this machine's Gradle cache:
# 19 of 27 sampled 32-bit libraries), so those ABIs are held to the 4 KiB page contract.
PAGE_ALIGNMENT = {'arm64-v8a': 16384, 'x86_64': 16384, 'armeabi-v7a': 4096, 'x86': 4096}
ZIP_ALIGNMENT = PAGE_ALIGNMENT['arm64-v8a']
REQUIRED_ABIS = frozenset(MACHINES)
DEFAULT_ABIS = ('armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64')
REQUIRED_CORE = frozenset({'libhermesvm.so', 'libreactnative.so', 'libc++_shared.so',
                           'libexpo-modules-core.so', 'libfbjni.so'})


def page_alignment(abi):
    """Required ELF/ZIP page alignment; an unknown ABI is held to the strictest rule."""
    return PAGE_ALIGNMENT.get(abi, ZIP_ALIGNMENT)


def _kib(value):
    return f'{value // 1024} KiB'


def _elf_error(data, abi):
    """Return the 16 KiB ELF violation for one library, or None when it is compliant."""
    if data[:4] != b'\x7fELF' or data[4] not in (1, 2) or data[5] not in (1, 2):
        return 'invalid ELF header'
    bits = data[4]
    endian = '<' if data[5] == 1 else '>'
    if bits != (2 if abi in ('arm64-v8a', 'x86_64') else 1):
        return 'ELF class does not match ABI'
    machine = struct.unpack_from(endian + 'H', data, 18)[0]
    if MACHINES.get(abi) != machine:
        return 'ELF machine does not match ABI'
    phoff = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, 32 if bits == 2 else 28)[0]
    size, count = struct.unpack_from(endian + 'HH', data, 54 if bits == 2 else 42)
    minimum = 56 if bits == 2 else 32
    if size < minimum or not count or phoff + size * count > len(data):
        return 'invalid program header table'
    loads = 0
    for index in range(count):
        offset = phoff + index * size
        if struct.unpack_from(endian + 'I', data, offset)[0] == 1:
            loads += 1
            align = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (48 if bits == 2 else 28))[0]
            if align < page_alignment(abi) or align & (align - 1):
                return f'PT_LOAD alignment below {_kib(page_alignment(abi))}'
            file_offset = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (8 if bits == 2 else 4))[0]
            virtual_address = struct.unpack_from(endian + ('Q' if bits == 2 else 'I'), data, offset + (16 if bits == 2 else 8))[0]
            if file_offset % align != virtual_address % align:
                return 'PT_LOAD offset and virtual address are misaligned'
    if not loads:
        return 'no loadable segment'
    return None


def check_zip_alignment(entries):
    """Pure ZIP-alignment check: entries are (name, compress_type, data_offset).

    The required alignment comes from the library's own ABI directory (lib/<abi>/<name>.so);
    an entry outside that layout falls back to the strictest (64-bit) rule.
    """
    errors = []
    for name, compress_type, data_offset in entries:
        parts = name.split('/')
        abi = parts[1] if len(parts) == 3 else None
        alignment = page_alignment(abi)
        if compress_type != zipfile.ZIP_STORED:
            errors.append(f'{name}: shared library is compressed; page-aligned delivery requires stored entries')
        elif data_offset % alignment != 0:
            errors.append(f'{name}: uncompressed data offset {data_offset} is not {_kib(alignment)} aligned')
    return errors


def _local_data_offset(stream, info):
    if info.header_offset < 0:
        return None
    stream.seek(info.header_offset)
    header = stream.read(30)
    if len(header) != 30 or header[:4] != b'PK\x03\x04':
        return None
    name_length, extra_length = struct.unpack_from('<HH', header, 26)
    return info.header_offset + 30 + name_length + extra_length


def load_contract(path):
    """Read the canonical ABI contract; a malformed or under-specified contract fails closed."""
    raw = json.loads(pathlib.Path(path).read_text(encoding='utf-8'))
    abis = list(raw.get('abis') or [])
    if not abis:
        raise ValueError(f'contract {path} declares no ABIs')
    unknown = sorted(set(abis) - set(MACHINES))
    if unknown:
        raise ValueError(f'contract {path} declares unsupported ABI(s): {", ".join(unknown)}')
    if len(set(abis)) != len(abis):
        raise ValueError(f'contract {path} declares duplicate ABIs')
    packaging = raw.get('packaging')
    if packaging not in ('universal', 'split'):
        raise ValueError(f'contract {path} has unknown packaging: {packaging}')
    core = frozenset(raw.get('coreLibraries') or REQUIRED_CORE)
    if not REQUIRED_CORE <= core:
        raise ValueError(f'contract {path} drops core libraries: '
                         f'{", ".join(sorted(REQUIRED_CORE - core))}')
    overrides = {}
    for name, abi_list in (raw.get('libraryAbiOverrides') or {}).items():
        selected = list(abi_list or [])
        if not selected or set(selected) - set(abis):
            raise ValueError(f'contract override for {name} is empty or outside the contract ABIs')
        if name in core:
            raise ValueError(f'contract override cannot waive core library {name}')
        overrides[name] = selected
    return {'abis': abis, 'packaging': packaging, 'core': core, 'overrides': overrides,
            'source': str(path)}


def _expected_library_abis(name, required, overrides, present_abis):
    """ABIs a library must appear in: contract override, else every contract ABI already in the archive."""
    declared = overrides.get(name)
    if declared is not None:
        return [abi for abi in declared if abi in present_abis]
    return [abi for abi in required if abi in present_abis]


def inspect_apk_report(apk, production=False, required_abis=None, packaging='universal',
                       allow_abi_specific=(), required_core=None, library_overrides=None):
    """Build a per-ABI report. `errors` is fail-closed; `warnings` never hide a violation."""
    library_overrides = dict(library_overrides or {})
    if required_core is None:
        required_core = REQUIRED_CORE
    elif isinstance(required_core, (list, tuple, set, frozenset)):
        required_core = frozenset(required_core)
    if required_abis is None:
        required_abis = list(DEFAULT_ABIS) if production else None
    elif isinstance(required_abis, str):
        required_abis = [abi.strip() for abi in required_abis.split(',') if abi.strip()]
    else:
        required_abis = list(required_abis)
    if required_abis is not None:
        unknown = sorted(set(required_abis) - set(MACHINES))
        if unknown:
            raise ValueError(f'unknown ABI(s): {", ".join(unknown)}')
        if len(set(required_abis)) != len(required_abis):
            raise ValueError('required ABIs contain duplicates')
    allow = frozenset(allow_abi_specific)
    errors = []
    libraries = collections.defaultdict(dict)
    alignment_entries = []
    with zipfile.ZipFile(apk) as archive, open(apk, 'rb') as stream:
        for item in archive.infolist():
            parts = item.filename.split('/')
            if len(parts) != 3 or parts[0] != 'lib' or not parts[2].endswith('.so'):
                continue
            abi, name = parts[1:]
            try:
                data = archive.read(item)
                error = _elf_error(data, abi)
            except (ValueError, IndexError, struct.error, zipfile.BadZipFile) as caught:
                error = str(caught)
            libraries[abi][name] = error
            offset = _local_data_offset(stream, item)
            alignment_entries.append((item.filename, item.compress_type, offset))

    for name, compress_type, offset in alignment_entries:
        if offset is None:
            errors.append(f'{name}: unreadable local header')
        else:
            errors.extend(check_zip_alignment([(name, compress_type, offset)]))
    for abi in sorted(libraries):
        for name, error in sorted(libraries[abi].items()):
            if error:
                errors.append(f'lib/{abi}/{name}: {error}')

    if not libraries:
        errors.append('APK contains no native shared libraries')

    if required_abis is not None:
        present = set(libraries)
        required = set(required_abis)
        if packaging == 'split':
            if len(present) != 1:
                errors.append(f'split packaging requires exactly one ABI per archive, found {len(present)}: '
                              f'{", ".join(sorted(present))}')
            for abi in sorted(present - required):
                errors.append(f'unexpected ABI in split archive: {abi}')
        else:
            for abi in sorted(required - present):
                errors.append(f'missing ABI: {abi}')
            for abi in sorted(present - required):
                errors.append(f'unexpected ABI: {abi}')
        for abi in sorted(required & present):
            missing = required_core - set(libraries[abi])
            if missing:
                errors.append(f'{abi} missing core libraries: {", ".join(sorted(missing))}')
        if packaging != 'split':
            archive_abis = sorted(present & required)
            union = set().union(*(set(libraries[abi]) for abi in archive_abis)) if archive_abis else set()
            for name in sorted(union - allow):
                expected = _expected_library_abis(name, required, library_overrides, set(archive_abis))
                absent = [abi for abi in expected if name not in libraries[abi]]
                if absent:
                    errors.append(f'ABI-specific library {name} is absent from: {", ".join(absent)}; '
                                  f'this packaging requires it in {", ".join(expected)}')
                if name in library_overrides:
                    extra = [abi for abi in archive_abis if name in libraries[abi] and abi not in expected]
                    if extra:
                        errors.append(f'library {name} ships in {", ".join(extra)} which the ABI contract '
                                      f'does not declare ({", ".join(expected)})')

    abis = sorted(libraries)
    per_abi = {}
    for abi in abis:
        abi_errors = [error for name, error in sorted(libraries[abi].items()) if error]
        if required_abis is not None:
            if abi not in required_abis:
                abi_errors.append('unexpected ABI')
            missing_core = required_core - set(libraries[abi])
            abi_errors.extend(f'missing core library {name}' for name in sorted(missing_core))
        per_abi[abi] = {
            'present': abi in (required_abis or abis),
            'pageAlignment': page_alignment(abi),
            'libraries': {name: {'elfPageAligned': error is None, 'error': error} for name, error in sorted(libraries[abi].items())},
            'errors': abi_errors,
        }
    if required_abis is not None:
        for abi in required_abis:
            if abi not in per_abi:
                per_abi[abi] = {'present': False, 'libraries': {}, 'errors': ['missing ABI']}
    return {
        'apk': str(apk),
        'packaging': packaging,
        'requiredAbis': required_abis,
        'abis': abis,
        'perAbi': per_abi,
        'errors': errors,
        'warnings': [],
    }


def inspect_apk(apk, production=False, required_abis=None, packaging='universal',
                allow_abi_specific=(), required_core=None, library_overrides=None):
    return inspect_apk_report(apk, production, required_abis, packaging, allow_abi_specific,
                              required_core, library_overrides)['errors']


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('apk', type=pathlib.Path)
    parser.add_argument('--production', action='store_true')
    parser.add_argument('--require-abis', default=None,
                        help='comma-separated ABI list; defaults to all four with --production')
    parser.add_argument('--contract', type=pathlib.Path, default=None,
                        help='canonical ABI contract JSON (scripts/android/native-abi-contract.json)')
    parser.add_argument('--packaging', choices=('universal', 'split'), default=None)
    parser.add_argument('--json', type=pathlib.Path, default=None)
    args = parser.parse_args()
    contract = None
    if args.contract:
        try:
            contract = load_contract(args.contract)
        except (OSError, ValueError, json.JSONDecodeError) as error:
            parser.exit(1, f'ABI contract rejected: {error}\n')
    abis = args.require_abis or (contract or {}).get('abis')
    packaging = args.packaging or (contract or {}).get('packaging') or 'universal'
    try:
        report = inspect_apk_report(args.apk, args.production, abis, packaging,
                                    required_core=(contract or {}).get('core'),
                                    library_overrides=(contract or {}).get('overrides'))
    except (OSError, zipfile.BadZipFile, ValueError) as error:
        parser.exit(1, f'Native compatibility verification failed: {error}\n')
    report['contract'] = (contract or {}).get('source')
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    summary = []
    for abi in report['requiredAbis'] or report['abis']:
        state = report['perAbi'].get(abi)
        if state is None or not state['present']:
            summary.append(f'{abi}=MISSING')
        elif state['errors']:
            summary.append(f'{abi}=FAIL')
        else:
            summary.append(f'{abi}=PASS({len(state["libraries"])} libs)')
    print('ABI report: ' + ' '.join(summary))
    errors = report['errors']
    if errors:
        parser.exit(1, '\n'.join(errors) + '\n')
    if args.production:
        with zipfile.ZipFile(args.apk) as archive:
            present = collections.defaultdict(set)
            for name in archive.namelist():
                parts = name.split('/')
                if len(parts) == 3 and parts[0] == 'lib' and parts[2].endswith('.so'):
                    present[parts[2]].add(parts[1])
            variants = {name: sorted(abis) for name, abis in present.items() if abis != set(DEFAULT_ABIS)}
            if variants:
                print('ABI-specific libraries (review module support):', variants)
    print('Native ELF page alignment (16 KiB for arm64-v8a/x86_64, 4 KiB for 32-bit ABIs) '
          'and ABI checks passed')


if __name__ == '__main__':
    main()
