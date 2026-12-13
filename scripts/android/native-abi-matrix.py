"""Authoritative lib -> ABI matrix from the intermediates the last real Gradle build produced.

`merged_native_libs` / `stripped_native_libs` are what AGP hands to the packager, so their per-ABI
contents answer "what does a build of this dependency graph actually contain" without rebuilding.
The reference APK is used to show what the *packaging* step finally emitted (the arm64-only
libimagedeviceruntime ABI filter collapsed it to one ABI), and every byte number is measured, not
estimated.
"""
import argparse
import json
import pathlib
import zipfile

ABIS = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']


def from_dir(root):
    """Sizes per ABI for every lib/<abi>/*.so below an AGP intermediate directory."""
    out = {}
    for abi in ABIS:
        sizes = {}
        for path in sorted(pathlib.Path(root).rglob(f'lib/{abi}/*.so')):
            sizes[path.name] = max(sizes.get(path.name, 0), path.stat().st_size)
        if sizes:
            out[abi] = sizes
    return out


def from_apk(apk):
    out = {}
    with zipfile.ZipFile(apk) as archive:
        for item in archive.infolist():
            parts = item.filename.split('/')
            if len(parts) == 3 and parts[0] == 'lib' and parts[2].endswith('.so'):
                out.setdefault(parts[1], {})[parts[2]] = {'bytes': item.file_size, 'storedBytes': item.compress_size}
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--merged', default='android/app/build/intermediates/merged_native_libs')
    parser.add_argument('--stripped', default='android/app/build/intermediates/stripped_native_libs')
    parser.add_argument('--apk', default='artifacts/release/BEUN-Academy.apk')
    parser.add_argument('--json', type=pathlib.Path, default=None)
    args = parser.parse_args()

    merged_root = pathlib.Path(args.merged)
    stripped_root = pathlib.Path(args.stripped)
    merged = from_dir(merged_root)
    stripped = from_dir(stripped_root)
    apk = from_apk(args.apk) if pathlib.Path(args.apk).exists() else {}

    names = sorted({name for abi in set(list(merged) + list(stripped) + list(apk))
                    for name in (merged.get(abi, {}) | stripped.get(abi, {}) | apk.get(abi, {}))})
    libraries = {}
    for name in names:
        row = {}
        for abi in ABIS:
            row[abi] = {
                'mergedBytes': merged.get(abi, {}).get(name),
                'strippedBytes': stripped.get(abi, {}).get(name),
                'apkBytes': (apk.get(abi, {}).get(name) or {}).get('bytes'),
            }
        libraries[name] = row

    per_abi = {abi: {
        'mergedLibs': len(merged.get(abi, {})),
        'strippedLibs': len(stripped.get(abi, {})),
        'strippedBytes': sum(stripped.get(abi, {}).values()),
        'apkLibs': len(apk.get(abi, {})),
        'apkStoredBytes': sum(info['storedBytes'] for info in apk.get(abi, {}).values()),
    } for abi in ABIS}

    built_from_source = [name for name in names
                         if any(libraries[name][abi]['mergedBytes'] for abi in ABIS)
                         and all(libraries[name][abi]['strippedBytes'] is None for abi in ABIS)]
    arm64_only = [name for name in names
                  if libraries[name]['arm64-v8a']['mergedBytes']
                  and not any(libraries[name][abi]['mergedBytes'] for abi in ABIS if abi != 'arm64-v8a')]
    report = {
        'sources': {'merged': str(merged_root), 'stripped': str(stripped_root), 'apk': args.apk},
        'libraryCount': len(names),
        'perAbi': per_abi,
        'arm64OnlyInMergedGraph': arm64_only,
        'missingFromStripped': built_from_source,
        'libraries': libraries,
    }
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2, sort_keys=True) + '\n', encoding='utf-8')

    print(f'{len(names)} native libraries across the merged graph')
    for abi in ABIS:
        item = per_abi[abi]
        print(f"  {abi:<12} merged={item['mergedLibs']:<3} stripped={item['strippedLibs']:<3} "
              f"strippedBytes={item['strippedBytes']:>10} inApk={item['apkLibs']}")
    print(f'arm64-only in the merged graph (locally built, single ABI): {", ".join(arm64_only) or "none"}')
    if built_from_source:
        print(f'present in merged but not stripped: {", ".join(built_from_source)}')

    non_native = None
    if pathlib.Path(args.apk).exists():
        with zipfile.ZipFile(args.apk) as archive:
            non_native = sum(item.compress_size for item in archive.infolist()
                             if not item.filename.startswith('lib/'))
        four_abi_native = sum(per_abi[abi]['strippedBytes'] for abi in ABIS if per_abi[abi]['strippedBytes'])
        arm64_native = per_abi['arm64-v8a']['strippedBytes']
        print(f'non-native stored payload {non_native}')
        print(f'projected four-ABI universal APK {non_native + four_abi_native} bytes '
              f'(reference single-ABI build {pathlib.Path(args.apk).stat().st_size}, native arm64 {arm64_native})')


if __name__ == '__main__':
    main()
