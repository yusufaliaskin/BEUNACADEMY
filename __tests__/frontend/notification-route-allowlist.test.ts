import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';

describe('validateNotificationRoute (V19-06)', () => {
  it('accepts /settings/calendar as a valid safe internal route', () => {
    const result = validateNotificationRoute('/settings/calendar');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBe('/settings/calendar');
    }
  });

  it('rejects non-existent /calendar route', () => {
    const result = validateNotificationRoute('/calendar');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.causeCode).toBe('UNKNOWN_NOTIFICATION_ROUTE');
    }
  });

  it('accepts supported tab, course, notification, and profile routes', () => {
    expect(validateNotificationRoute('/(tabs)/home')).toEqual({ ok: true, data: '/(tabs)/home' });
    expect(validateNotificationRoute('/course/py-101')).toEqual({ ok: true, data: '/course/py-101' });
    expect(validateNotificationRoute('/courses/py-101')).toEqual({ ok: true, data: '/course/py-101' });
    expect(validateNotificationRoute('/notifications')).toEqual({ ok: true, data: '/notifications' });
    expect(validateNotificationRoute('/profile')).toEqual({ ok: true, data: '/profile' });
  });

  it('rejects unsafe external, scheme, traversal, and unlisted routes', () => {
    expect(validateNotificationRoute('https://evil.example').ok).toBe(false);
    expect(validateNotificationRoute('javascript:alert(1)').ok).toBe(false);
    expect(validateNotificationRoute('//evil.example').ok).toBe(false);
    expect(validateNotificationRoute('/course/../admin').ok).toBe(false);
    expect(validateNotificationRoute('/studio').ok).toBe(false);
    expect(validateNotificationRoute('/settings/mfa').ok).toBe(false);
  });
});
