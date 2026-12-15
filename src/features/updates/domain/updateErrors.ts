/**
 * Typed APK-update error classification (A02-NEW-03). The error message always equals the
 * code so existing string-based callers/tests keep working, while `code` is authoritative.
 */
export const APK_UPDATE_ERROR_CODES = [
  'DOWNLOAD_FAILED',
  'DOWNLOAD_TIMEOUT',
  'DOWNLOAD_CANCELLED',
  'NETWORK',
  'INSUFFICIENT_STORAGE',
  'CHECKSUM_MISMATCH',
  'SIZE_MISMATCH',
  'INVALID_PACKAGE',
  'UNSUPPORTED_PLATFORM',
  'APK_UPDATE_UNAVAILABLE',
  'APK_INSPECTOR_UNAVAILABLE',
  'APK_INTEGRITY_UNAVAILABLE',
  'INSTALL_PERMISSION_REQUIRED',
  'INSTALL_FAILED',
] as const;

export type ApkUpdateErrorCode = (typeof APK_UPDATE_ERROR_CODES)[number];

const KNOWN = new Set<string>(APK_UPDATE_ERROR_CODES);

export class ApkUpdateError extends Error {
  readonly code: ApkUpdateErrorCode;

  constructor(code: ApkUpdateErrorCode) {
    super(code);
    this.name = 'ApkUpdateError';
    this.code = code;
  }
}

function textOf(caught: unknown): string {
  if (caught instanceof Error) return `${caught.name} ${caught.message}`;
  return typeof caught === 'string' ? caught : '';
}

/** Classifies any thrown value; `fallback` is used when nothing specific matches. */
export function classifyApkUpdateError(
  caught: unknown,
  fallback: ApkUpdateErrorCode = 'INSTALL_FAILED',
): ApkUpdateErrorCode {
  if (caught instanceof ApkUpdateError) return caught.code;
  if (caught instanceof Error && KNOWN.has(caught.message)) return caught.message as ApkUpdateErrorCode;
  const text = textOf(caught);
  if (/ENOSPC|no space left|insufficient (storage|space)|not enough (storage|space)/i.test(text)) return 'INSUFFICIENT_STORAGE';
  if (/REQUEST_INSTALL_PACKAGES|unknown (apps|sources)|install.{0,40}permission|permission.{0,40}install/i.test(text)) {
    return 'INSTALL_PERMISSION_REQUIRED';
  }
  if (/parse|invalid.{0,20}(apk|package)|INSTALL_PARSE_FAILED|not an? (apk|zip)/i.test(text)) return 'INVALID_PACKAGE';
  if (/network|ENOTFOUND|ECONN|offline|timed? ?out|unreachable|ERR_INTERNET/i.test(text)) return 'NETWORK';
  return fallback;
}

const MESSAGES: Record<ApkUpdateErrorCode, string> = {
  DOWNLOAD_FAILED: 'Güncelleme indirilemedi. Bağlantınızı kontrol edip tekrar deneyin.',
  DOWNLOAD_TIMEOUT: 'Güncelleme indirmesi zaman aşımına uğradı. Bağlantınızı kontrol edip tekrar deneyin.',
  DOWNLOAD_CANCELLED: 'Güncelleme indirmesi iptal edildi.',
  NETWORK: 'Ağ bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.',
  INSUFFICIENT_STORAGE: 'Cihazda yeterli depolama alanı yok. Yer açıp tekrar deneyin.',
  CHECKSUM_MISMATCH: 'İndirilen dosyanın SHA-256 özeti doğrulanamadı. Kurulum engellendi.',
  SIZE_MISMATCH: 'İndirilen dosya boyutu doğrulanamadı. Kurulum engellendi.',
  INVALID_PACKAGE: 'İndirilen APK geçerli bir paket değil. Kurulum engellendi.',
  UNSUPPORTED_PLATFORM: 'Uygulama içi güncelleme bu platformda desteklenmiyor.',
  APK_UPDATE_UNAVAILABLE: 'Uygulama içi güncelleme bu dağıtımda kullanılamıyor.',
  APK_INSPECTOR_UNAVAILABLE: 'APK güvenlik doğrulaması bu ortamda kullanılamıyor; kurulum engellendi.',
  APK_INTEGRITY_UNAVAILABLE: 'APK güvenlik doğrulaması bu ortamda kullanılamıyor; kurulum engellendi.',
  INSTALL_PERMISSION_REQUIRED:
    'Kurulum için Android ayarlarından bu kaynağa "bilinmeyen uygulama yükleme" izni vermeniz gerekir.',
  INSTALL_FAILED: 'Kurulum başlatılamadı. Lütfen tekrar deneyin.',
};

export function describeApkUpdateError(code: ApkUpdateErrorCode): string {
  return MESSAGES[code];
}
