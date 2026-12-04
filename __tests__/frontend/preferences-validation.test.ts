import { sanitizePreferencesUpdate } from '@/features/profile/domain/profileValidation';

describe('learning preference validation', () => {
  it('accepts valid learning, reading and glass preferences', () => {
    const result = sanitizePreferencesUpdate({
      dailyGoalMinutes: 30,
      weeklyGoalMinutes: 180,
      autoNextLesson: true,
      defaultVideoSpeed: 1.25,
      readingTheme: 'sepia',
      liquidGlassMode: 'reduced',
      reminderTime: '20:30',
      reduceTransparency: false,
      hapticsEnabled: true,
    });
    expect(result.ok).toBe(true);
  });

  it('rejects out-of-range goals, speeds and malformed times', () => {
    expect(sanitizePreferencesUpdate({ weeklyGoalMinutes: -5 }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ weeklyGoalMinutes: 20000 }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ defaultVideoSpeed: 0.4 }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ defaultVideoSpeed: 2.5 }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ reminderTime: '25:00' }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ reminderTime: '9:5' }).ok).toBe(false);
  });

  it('rejects unknown enums', () => {
    expect(sanitizePreferencesUpdate({ readingTheme: 'neon' }).ok).toBe(false);
    expect(sanitizePreferencesUpdate({ liquidGlassMode: 'max' }).ok).toBe(false);
  });
});
