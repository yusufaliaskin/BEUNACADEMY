"""Inventory APK native libraries against the artifacts on disk that provide them.

Read-only. Sources: the APK itself, prebuilt AARs in the Gradle cache and under
node_modules, and locally built jni intermediates. Nothing is inferred from
package.json alone; a library with only a single-ABI artifact is reported as such.
"""
import argparse
import collections
import importlib.util
import json
import pathlib
import zipfile

KNOWN_ABIS = ('armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64')
REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]

_COMPAT_SPEC = importlib.util.spec_from_file_location(
    'apk_native_compat', REPO_ROOT / 'scripts/release/apk_native_compat.py')
compat = importlib.util.module_from_spec(_COMPAT_SPEC)
_COMPAT_SPEC.loader.exec_module(compat)

# Human-readable owner for each library, matched on the Gradle coordinate or module directory.
PROVENANCE_LABELS = (
    ('react-android', 'React Native (react-android AAR)'),
    ('hermes-android', 'React Native / Hermes engine'),
    ('fbjni', 'React Native / fbjni'),
    ('fresco', 'React Native image pipeline (Fresco)'),
    ('imagepipeline-native', 'React Native image pipeline (Fresco)'),
    ('native-imagetranscoder', 'React Native image transcoder (Fresco)'),
    ('native-filters', 'React Native image filters (Fresco)'),
    ('static-webp', 'React Native WebP support (Fresco)'),
    ('gifimage', 'React Native GIF support (Fresco)'),
    ('zstd-kmp', 'squareup zstd-kmp (compression)'),
    ('datastore-core', 'androidx datastore'),
    ('c++_shared', 'NDC C++ runtime (libc++_shared)'),
    ('react-native-reanimated', 'react-native-reanimated'),
    ('react-native-gesture-handler', 'react-native-gesture-handler'),
    ('react-native-screens', 'react-native-screens'),
    ('react-native-svg', 'react-native-svg'),
    ('react-native-safe-area-context', 'react-native-safe-area-context'),
    ('react-native-sqlite', 'sqlite binding'),
    ('expo-sqlite', 'expo-sqlite'),
    ('expo-secure-store', 'expo-secure-store'),
    ('expo-modules-core', 'expo-modules-core'),
    ('expo-modules-jsi', 'expo-modules-jsi'),
    ('expo-media-library', 'expo-media-library'),
    ('expo-audio', 'expo-audio'),
    ('expo-video', 'expo-video'),
    ('expo-image', 'expo-image'),
    ('appmodules', 'app aggregate (libappmodules, RN autolinking)'),
)


def label_for(name, sources):
    haystack = ' '.join([name, *sources]).lower()
    for needle, label in PROVENANCE_LABELS:
        if needle.lower() in haystack:
            return label
    return 'unattributed'


def coordinate_from_path(path):
    """Best-effort Gradle coordinate from a cache or node_modules path."""
    parts = pathlib.Path(path).as_posix().split('/')
    if 'modules-2' in parts:
        tail = parts[parts.index('modules-2') + 2:]
        return ':'.join(tail[:3]) if len(tail) >= 3 else '/'.join(tail[:2])
    for index, part in enumerate(parts):
        if part == 'node_modules':
            return '/'.join(parts[index + 1:index + 3])
    return '/'.join(parts[-3:])


def aar_libraries(roots):
    """lib name -> {abi: [artifact path]} from AARs containing jni/ libraries.

    Only prebuilt (Gradle cache) AARs count as upstream evidence. AARs emitted by a
    local source build under android/build/ are last-build evidence, not upstream truth.
    """
    found = collections.defaultdict(lambda: collections.defaultdict(list))
    page_align = collections.defaultdict(dict)
    sources = collections.defaultdict(set)
    for root in roots:
        if not root.exists():
            continue
        for aar in root.rglob('*.aar'):
            if _is_local_build(aar):
                continue
            coordinate = coordinate_from_path(aar)
            try:
                with zipfile.ZipFile(aar) as archive:
                    names = [entry for entry in archive.namelist()
                             if entry.startswith('jni/') and entry.endswith('.so')]
                    for entry in names:
                        parts = entry.split('/')
                        if len(parts) != 3 or parts[1] not in KNOWN_ABIS:
                            continue
                        abi = parts[1]
                        found[parts[2]][abi].append(f'{aar}!{entry}')
                        sources[parts[2]].add(coordinate)
                        if parts[2] not in page_align or page_align[parts[2]].get(abi) is not False:
                            try:
                                page_align[parts[2]][abi] = compat._elf_error(archive.read(entry), abi) is None
                            except (OSError, ValueError):
                                page_align[parts[2]].setdefault(abi, None)
            except (OSError, zipfile.BadZipFile):
                continue
    return found, page_align, sources


def apk_libraries(apk):
    libs = collections.defaultdict(set)
    with zipfile.ZipFile(apk) as archive:
        for name in archive.namelist():
            parts = name.split('/')
            if len(parts) == 3 and parts[0] == 'lib' and parts[2].endswith('.so'):
                libs[parts[2]].add(parts[1])
    return libs


def _is_local_build(aar):
    return '/android/build/' in aar.as_posix() or '\\android\\build\\' in str(aar)


LOCAL_PATTERNS = (
    '*/android/build/intermediates/**/jni/*/*.so',
    '*/android/build/intermediates/**/obj/*/*.so',
    '*/android/.cxx/**/obj/*/*.so',
)


def jni_intermediates(repo_root, node_modules):
    """lib name -> {abi: [artifact path]} from locally built jni/CMake output directories."""
    found = collections.defaultdict(lambda: collections.defaultdict(list))
    for pattern in ('android/app/build/intermediates/**/obj/*/*.so', 'android/app/.cxx/**/obj/*/*.so'):
        for so in repo_root.glob(pattern):
            abi = so.parent.name
            if abi in KNOWN_ABIS:
                found[so.name][abi].append(str(so))
    for pattern in LOCAL_PATTERNS:
        for so in node_modules.glob(pattern):
            abi = so.parent.name
            if abi in KNOWN_ABIS:
                found[so.name][abi].append(str(so))
    return found


def classify(aar_entry, local_entry, page_align, name):
    """Verdict for one library from real on-disk artifacts, never from package.json."""
    abi_sets = set(aar_entry)
    source = 'prebuilt-aar' if abi_sets else None
    if not abi_sets and local_entry:
        abi_sets = set(local_entry)
        source = 'local-source-build'
    if not abi_sets:
        return {'abiEvidence': [], 'source': 'unknown', 'verdict': 'NO_ARTIFACT_EVIDENCE',
                'pageAlignByAbi': {}}
    full = set(KNOWN_ABIS) <= abi_sets
    if source == 'prebuilt-aar':
        verdict = 'FOUR_ABI_UPSTREAM' if full else 'UPSTREAM_ABI_RESTRICTED'
    else:
        verdict = 'LOCAL_BUILD_ALL_FOUR' if full else 'LOCAL_ARTIFACT_MATCHES_LAST_BUILD'
    return {'abiEvidence': sorted(abi_sets), 'source': source, 'verdict': verdict,
            'pageAlignByAbi': dict(page_align.get(name, {}))}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('apk', type=pathlib.Path)
    parser.add_argument('--gradle-cache', type=pathlib.Path, default=pathlib.Path.home() / '.gradle' / 'caches')
    parser.add_argument('--node-modules', type=pathlib.Path, default=pathlib.Path('node_modules'))
    parser.add_argument('--contract', type=pathlib.Path,
                        default=REPO_ROOT / 'scripts/android/native-abi-contract.json')
    parser.add_argument('--json', type=pathlib.Path, default=None)
    args = parser.parse_args()

    apk_libs = apk_libraries(args.apk)
    aars, page_align, sources = aar_libraries([args.gradle_cache, args.node_modules])
    local = jni_intermediates(pathlib.Path('.'), args.node_modules)
    for name, entries in local.items():
        for abi, paths in entries.items():
            try:
                data = pathlib.Path(paths[0]).read_bytes()
            except OSError:
                continue
            page_align.setdefault(name, {})[abi] = compat._elf_error(data, abi) is None

    contract = json.loads(args.contract.read_text(encoding='utf-8')) if args.contract.exists() else None
    contract_abis = set(contract['abis']) if contract else set(KNOWN_ABIS)

    libraries = {}
    for name in sorted(set(apk_libs) | set(aars) | set(local)):
        entry = {'inApkAbis': sorted(apk_libs.get(name, set())),
                 'inGraph': bool(aars.get(name) or local.get(name)),
                 **classify(aars.get(name, {}), local.get(name), page_align, name)}
        entry['providedBy'] = label_for(name, sorted(sources.get(name, [])) +
                                        [coordinate_from_path(p) for p in sum(local.get(name, {}).values(), [])])
        entry['gradleCoordinates'] = sorted(sources.get(name, []))[:4]
        libraries[name] = entry

    four_abi_truth = {
        'provenFourAbi': sorted(n for n, i in libraries.items()
                               if i['verdict'] in ('FOUR_ABI_UPSTREAM', 'LOCAL_BUILD_ALL_FOUR')),
        'provenRestricted': sorted(n for n, i in libraries.items() if i['verdict'] == 'UPSTREAM_ABI_RESTRICTED'),
        'unprovenLocalOnly': sorted(n for n, i in libraries.items()
                                    if i['verdict'] == 'LOCAL_ARTIFACT_MATCHES_LAST_BUILD'),
        'notInApkButInGraph': sorted(n for n, i in libraries.items() if not i['inApkAbis'] and i['inGraph']),
    }
    contract_violation = [n for n in four_abi_truth['provenRestricted']
                         if n in apk_libs and not contract_abis <= set(libraries[n]['abiEvidence'])]
    report = {
        'apk': str(args.apk),
        'contract': str(args.contract) if contract else None,
        'contractAbis': sorted(contract_abis),
        'apkAbis': sorted({abi for abis in apk_libs.values() for abi in abis}),
        'libraries': libraries,
        'fourAbiBuildTruth': four_abi_truth,
        'contractOverridesJustifiedBy': contract_violation,
        'upstreamRisk': sorted(set(four_abi_truth['provenRestricted'])),
        'note': ('LOCAL_ARTIFACT_MATCHES_LAST_BUILD means the on-disk intermediate only exists for the '
                 'ABI of the last build; it neither proves nor disproves four-ABI support. '
                 'UPSTREAM_ABI_RESTRICTED is the only verdict that justifies a contract libraryAbiOverride.'),
    }
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + '\n', encoding='utf-8')

    print(f"{'library':47} {'APK abis':11} {'evidence abis':34} {'pageAlign':16} source/verdict")
    for name, info in libraries.items():
        elf = info.get('pageAlignByAbi', {})
        elf_text = ','.join(f'{abi.split("-")[-1]}:{"Y" if v else "N"}' for abi, v in sorted(elf.items())) or '-'
        print(f"{name:47} {','.join(info['inApkAbis']) or '-':11} "
              f"{','.join(info['abiEvidence']) or '-':34} {elf_text:16} {info['source']}/{info['verdict']}")
    print()
    for key, values in four_abi_truth.items():
        print(f'{key}: {len(values)} {values if key != "provenFourAbi" else ""}')
    print(f'Libraries in the graph but absent from this APK: {four_abi_truth["notInApkButInGraph"]}')
    print(f'Contract overrides justified by upstream evidence: {contract_violation or "none"}')
    print(f'APK: {len(apk_libs)} libraries across ABI(s) {report["apkAbis"]}')


if __name__ == '__main__':
    main()
