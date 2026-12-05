import { courseCoverVariant } from '@/design-system/learning/courseCoverVariants';

const base = 'https://example.supabase.co/storage/v1/object/public/course-covers';

describe('courseCoverVariant', () => {
  it('maps the three hosted courses to width-specific WebP derivatives', () => {
    expect(courseCoverVariant(`${base}/course-beun-linux-101/cover.png`, 320))
      .toBe(`${base}/optimized/course-beun-linux-101/cover-320.webp`);
    expect(courseCoverVariant(`${base}/course-beun-cybersec-101/cover.png`, 640))
      .toBe(`${base}/optimized/course-beun-cybersec-101/cover-640.webp`);
    expect(courseCoverVariant(`${base}/course-beun-network-101/cover.png`, 960))
      .toBe(`${base}/optimized/course-beun-network-101/cover-960.webp`);
  });

  it('keeps originals for unknown courses or non-canonical URLs', () => {
    expect(courseCoverVariant(`${base}/course-future-101/cover.png`, 640))
      .toBe(`${base}/course-future-101/cover.png`);
    expect(courseCoverVariant(`${base}/course-beun-linux-101/other.png`, 640))
      .toBe(`${base}/course-beun-linux-101/other.png`);
    expect(courseCoverVariant(null, 640)).toBeNull();
  });

  it('drops query parameters when building the derivative path', () => {
    expect(courseCoverVariant(`${base}/course-beun-linux-101/cover.png?v=3`, 320))
      .toBe(`${base}/optimized/course-beun-linux-101/cover-320.webp`);
  });
});
