import { deriveDisplayName, isValidEmail, normalizeRole, validatePersonName } from '@/features/auth/domain/accountValidation';
import { canAccessStudio, hasCapability, resolveWorkspaceRoute, ROLE_CAPABILITIES } from '@/features/auth/domain/permissions';
import { sanitizeProfileUpdate } from '@/features/profile/domain/profileValidation';

describe('three-role product architecture', () => {
  it('maps legacy hosted roles to the product roles without losing staff access', () => {
    expect(normalizeRole('creator')).toBe('instructor');
    expect(normalizeRole('moderator')).toBe('instructor');
    expect(normalizeRole('instructor')).toBe('instructor');
    expect(normalizeRole('admin')).toBe('admin');
    expect(normalizeRole('user')).toBe('user');
    expect(normalizeRole(null)).toBe('user');
  });

  it('opens the correct workspace from the backend role', () => {
    expect(resolveWorkspaceRoute('user')).toBe('/(tabs)/home');
    expect(resolveWorkspaceRoute('instructor')).toBe('/studio');
    expect(resolveWorkspaceRoute('admin')).toBe('/studio');
    expect(resolveWorkspaceRoute(null)).toBe('/(tabs)/home');
  });

  it('keeps publishing and role management admin-only', () => {
    expect(canAccessStudio('user')).toBe(false);
    expect(canAccessStudio('instructor')).toBe(true);
    expect(hasCapability('instructor', 'content.create')).toBe(true);
    expect(hasCapability('instructor', 'content.publish')).toBe(false);
    expect(hasCapability('instructor', 'instructor.manage')).toBe(false);
    expect(hasCapability('admin', 'content.publish')).toBe(true);
    expect(hasCapability('admin', 'instructor.manage')).toBe(true);
    expect(hasCapability('user', 'content.create')).toBe(false);
    expect(ROLE_CAPABILITIES.admin).toContain('audit.read');
  });

  it('accepts Turkish and multi-word names while rejecting control characters', () => {
    const ok = validatePersonName({ firstName: 'Ayşe Nur', lastName: 'Öztürk' });
    expect(ok.ok).toBe(true);
    expect(ok.firstName).toBe('Ayşe Nur');
    expect(ok.lastName).toBe('Öztürk');
    expect(deriveDisplayName(ok.firstName, ok.lastName)).toBe('Ayşe Nur Öztürk');
    expect(validatePersonName({ firstName: "Elif'Can", lastName: 'Yılmaz-Kaya' }).ok).toBe(true);
    expect(validatePersonName({ firstName: '', lastName: 'Yılmaz' }).ok).toBe(false);
    expect(validatePersonName({ firstName: 'Ayşe2', lastName: 'Yılmaz' }).ok).toBe(false);
    expect(validatePersonName({ firstName: 'Ayşe\u0000', lastName: 'Yılmaz' }).ok).toBe(false);
    expect(validatePersonName({ firstName: 'A'.repeat(61), lastName: 'Yılmaz' }).ok).toBe(false);
  });

  it('accepts Turkish profile names and still blocks privilege fields', () => {
    const okName = sanitizeProfileUpdate({ firstName: 'Ayşe Nur', lastName: 'Öztürk' });
    expect(okName.ok).toBe(true);
    if (okName.ok) {
      expect(okName.data.firstName).toBe('Ayşe Nur');
      expect(okName.data.lastName).toBe('Öztürk');
    }
    expect(sanitizeProfileUpdate({ firstName: 'Ayşe', lastName: '' }).ok).toBe(false);
    expect(sanitizeProfileUpdate({ firstName: 'Ayşe', lastName: 'Yılmaz', role: 'admin' }).ok).toBe(false);
  });

  it('validates email shape for registration', () => {
    expect(isValidEmail('kullanici@beun.edu.tr')).toBe(true);
    expect(isValidEmail('bad@')).toBe(false);
    expect(isValidEmail('a b@example.com')).toBe(false);
  });
});
