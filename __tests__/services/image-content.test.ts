import { sniffImageMime } from '@/features/profile/data/imageContent';

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe('avatar image content sniffing', () => {
  it('recognizes JPEG, PNG and WebP magic bytes', () => {
    expect(sniffImageMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffImageMime(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe('image/webp');
  });

  it('rejects non-image and truncated payloads', () => {
    expect(sniffImageMime(bytes(0x25, 0x50, 0x44, 0x46))).toBeNull();
    expect(sniffImageMime(bytes(0x89, 0x50))).toBeNull();
    expect(sniffImageMime(new Uint8Array())).toBeNull();
  });
});
