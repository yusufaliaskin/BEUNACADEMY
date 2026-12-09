import { createCourseCoverKey } from './courseCoverService';

describe('createCourseCoverKey', () => {
  it('creates a unique course-scoped key with the MIME extension', () => {
    expect(createCourseCoverKey('course-abc_2', 'uuid-1', 'image/webp'))
      .toBe('courses/course-abc_2/covers/uuid-1.webp');
  });

  it('rejects invalid course identifiers and unsupported MIME types', () => {
    expect(() => createCourseCoverKey('../other', 'uuid-1', 'image/jpeg')).toThrow();
    expect(() => createCourseCoverKey('course-1', 'uuid-1', 'image/gif')).toThrow();
  });
});
