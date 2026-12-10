import { AppError } from '@/contracts/errors';
import { getSupabaseClient } from '@/services/supabase/client';

export interface MfaFactor {
  readonly id: string;
  readonly status: string;
  readonly friendlyName: string | null;
}

export interface MfaEnrollment {
  readonly factorId: string;
  readonly qrCode: string;
  readonly secret: string;
}

export interface MfaRepository {
  listFactors(): Promise<readonly MfaFactor[]>;
  enrollTotp(): Promise<MfaEnrollment>;
  verifyTotp(factorId: string, code: string): Promise<void>;
  unenrollTotp(factorId: string): Promise<void>;
}

function fail(messageKey: string, safeMessage: string): AppError {
  return new AppError({ code: 'UNKNOWN', messageKey, safeMessage });
}

export class SupabaseMfaRepository implements MfaRepository {
  private client() {
    const client = getSupabaseClient();
    if (!client.ok) throw client.error;
    return client.data;
  }

  async listFactors(): Promise<readonly MfaFactor[]> {
    const { data, error } = await this.client().auth.mfa.listFactors();
    if (error) throw fail('mfa.listFailed', 'Doğrulama faktörleri yüklenemedi.');
    return (data?.totp ?? []).map((factor) => ({
      id: factor.id,
      status: factor.status,
      friendlyName: factor.friendly_name ?? null,
    }));
  }

  async enrollTotp(): Promise<MfaEnrollment> {
    const { data, error } = await this.client().auth.mfa.enroll({ factorType: 'totp' });
    if (error || !data) throw fail('mfa.enrollFailed', 'MFA kurulumu başlatılamadı.');
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  }

  async verifyTotp(factorId: string, code: string): Promise<void> {
    const client = this.client();
    const challenge = await client.auth.mfa.challenge({ factorId });
    if (challenge.error || !challenge.data) throw fail('mfa.challengeFailed', 'Doğrulama başlatılamadı.');
    const verify = await client.auth.mfa.verify({
      factorId, challengeId: challenge.data.id, code: code.trim(),
    });
    if (verify.error) throw fail('mfa.verifyFailed', 'Kod doğrulanamadı.');
  }

  async unenrollTotp(factorId: string): Promise<void> {
    const { error } = await this.client().auth.mfa.unenroll({ factorId });
    if (error) throw fail('mfa.unenrollFailed', 'Faktör kaldırılamadı.');
  }
}
