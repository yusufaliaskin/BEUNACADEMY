const OPTIMIZED_COURSE_IDS = new Set([
  'course-beun-cybersec-101',
  'course-beun-linux-101',
  'course-beun-network-101',
]);

export type CourseCoverWidth = 320 | 640 | 960;

/**
 * Returns a locally generated WebP derivative for the known course covers.
 * Original PNG objects stay untouched and remain the fallback for every other course.
 */
export function courseCoverVariant(
  coverUrl: string | null | undefined,
  width: CourseCoverWidth,
): string | null {
  if (!coverUrl) return null;
  const match = coverUrl.match(/^(.*\/storage\/v1\/object\/public\/course-covers\/)([^/]+)\/cover\.png(?:\?.*)?$/);
  if (!match) return coverUrl;
  const [, prefix, courseId] = match;
  if (!prefix || !courseId || !OPTIMIZED_COURSE_IDS.has(courseId)) return coverUrl;
  return `${prefix}optimized/${courseId}/cover-${width}.webp`;
}
