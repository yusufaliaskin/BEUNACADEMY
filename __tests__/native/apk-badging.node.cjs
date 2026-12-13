const { test, expect } = require('@jest/globals');
const { parseNativeAbis } = require('../../scripts/release/apk-badging.cjs');

test('reads every ABI from aapt badging without including unrelated values', () => {
  expect(parseNativeAbis("native-code: 'armeabi-v7a' 'arm64-v8a' 'x86' 'x86_64'\nother: 'ignored'"))
    .toEqual(['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']);
  expect(parseNativeAbis("native-code: 'arm64-v8a'")).toEqual(['arm64-v8a']);
  expect(parseNativeAbis('no native-code')).toEqual([]);
});
