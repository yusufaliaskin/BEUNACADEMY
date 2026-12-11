import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { EN_STRINGS } from './en';

export type AppLanguage = 'tr' | 'en';

const LANGUAGE_KEY = 'beun.language.preference.v1';
const VALID: readonly AppLanguage[] = ['tr', 'en'];

let current: AppLanguage = 'tr';
const listeners = new Set<() => void>();

function normalize(value: string | null | undefined): AppLanguage | null {
  return value && (VALID as readonly string[]).includes(value) ? (value as AppLanguage) : null;
}

function webStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function getLanguage(): AppLanguage {
  return current;
}

export function localeTag(language: AppLanguage = current): string {
  return language === 'en' ? 'en-US' : 'tr-TR';
}

export function getStoredLanguageSync(): AppLanguage | null {
  return normalize(webStorage()?.getItem(LANGUAGE_KEY));
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLanguage(): AppLanguage {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}

export async function setLanguage(language: AppLanguage): Promise<void> {
  if (current === language) return;
  current = language;
  emit();
  try {
    webStorage()?.setItem(LANGUAGE_KEY, language);
  } catch {
    // In-memory state still applies for this session.
  }
  if (Platform.OS === 'web') return;
  try {
    const secureStore = await import('expo-secure-store');
    await secureStore.setItemAsync(LANGUAGE_KEY, language);
  } catch {
    // In-memory state still applies for this session.
  }
}

export async function readStoredLanguage(): Promise<AppLanguage | null> {
  const sync = getStoredLanguageSync();
  if (sync) return sync;
  if (Platform.OS === 'web') return null;
  try {
    const secureStore = await import('expo-secure-store');
    return normalize(await secureStore.getItemAsync(LANGUAGE_KEY));
  } catch {
    return null;
  }
}

const MONTH_DAYS: readonly (readonly [RegExp, string])[] = [
  [/\bOcak\b/g, 'January'],
  [/\bŞubat\b/g, 'February'],
  [/\bMart\b/g, 'March'],
  [/\bNisan\b/g, 'April'],
  [/\bMayıs\b/g, 'May'],
  [/\bHaziran\b/g, 'June'],
  [/\bTemmuz\b/g, 'July'],
  [/\bAğustos\b/g, 'August'],
  [/\bEylül\b/g, 'September'],
  [/\bEkim\b/g, 'October'],
  [/\bKasım\b/g, 'November'],
  [/\bAralık\b/g, 'December'],
  [/\bPazartesi\b/g, 'Monday'],
  [/\bSalı\b/g, 'Tuesday'],
  [/\bÇarşamba\b/g, 'Wednesday'],
  [/\bPerşembe\b/g, 'Thursday'],
  [/\bCuma\b/g, 'Friday'],
  [/\bCumartesi\b/g, 'Saturday'],
  [/\bPazar\b/g, 'Sunday'],
];

const DYNAMIC_RULES: readonly (readonly [RegExp, (match: RegExpMatchArray) => string])[] = [
  [/^(\d+) ders$/, (m) => `${m[1]} ${Number(m[1]) === 1 ? 'lesson' : 'lessons'}`],
  [/^(\d+) modül$/, (m) => `${m[1]} ${Number(m[1]) === 1 ? 'module' : 'modules'}`],
  [/^(\d+) sa$/, (m) => `${m[1]} hr`],
  [/^(\d+) sa (\d+) dk$/, (m) => `${m[1]} hr ${m[2]} min`],
  [/^(\d+) dk$/, (m) => `${m[1]} min`],
  [/^(\d+) \/ (\d+) dk$/, (m) => `${m[1]} / ${m[2]} min`],
  [/^(\d+) kurs$/, (m) => `${m[1]} ${Number(m[1]) === 1 ? 'course' : 'courses'}`],
  [/^(\d+)\/(\d+) kurs tamamlandı$/, (m) => `${m[1]}/${m[2]} courses completed`],
  [/^(\d+)\/(\d+) kurs · %(\d+)$/, (m) => `${m[1]}/${m[2]} courses · ${m[3]}%`],
  [/^(\d+) kurs · (.+)$/, (m) => `${m[1]} ${Number(m[1]) === 1 ? 'course' : 'courses'} · ${translateText(m[2] ?? '', 'en')}`],
  [/^~(\d+) saat$/, (m) => `~${m[1]} hr`],
  [/^(.+) · (\d+) sa(?: (\d+) dk)?$/, (m) => `${EN_STRINGS[m[1] ?? ''] ?? m[1]} · ${m[2]} hr${m[3] ? ` ${m[3]} min` : ''}`],
  [/^(.+) · (\d+) dk$/, (m) => `${EN_STRINGS[m[1] ?? ''] ?? m[1]} · ${m[2]} min`],
  [/^(.+) Final Sınavı$/, (m) => `${m[1]} Final Exam`],
  [/^(.+) Sınavı$/, (m) => `${m[1]} Exam`],
  [/^(.+) kursunu yayından kaldır$/, (m) => `Unpublish ${m[1]}`],
  [/^(.+) kursunu yayınla$/, (m) => `Publish ${m[1]}`],
  [/^(.+) kurs kapağı$/, (m) => `${m[1]} course cover`],
  [/^(.+) — Beun Academy$/, (m) => `${m[1]} — BEUN Academy`],
  [/^(\d+) kursa kayıt tamamlanamadı\. Tekrar deneyin\.$/, (m) => `Enrollment failed for ${m[1]} courses. Try again.`],
  [/^(\d+)\. adım: (.+)$/, (m) => `Step ${m[1]}: ${m[2]}`],
  [/^(.+) öğesini aşağı taşı$/, (m) => `Move ${m[1]} down`],
  [/^(.+) öğesini yukarı taşı$/, (m) => `Move ${m[1]} up`],
  [/^(\d+)\. çifti sil$/, (m) => `Delete pair ${m[1]}`],
  [/^(\d+)\/(\d+) adım · (Tamamlandı|Devam ediyor)$/, (m) => `${m[1]}/${m[2]} steps · ${m[3] === 'Tamamlandı' ? 'Completed' : 'In progress'}`],
  [/^(.+) düzenle$/, (m) => `Edit ${m[1]}`],
  [/^(.+) projesini aç$/, (m) => `Open ${m[1]} project`],
  [/^(.+) eşleşmesini kaldır$/, (m) => `Remove match for ${m[1]}`],
  [/^(.+) kat oynatma hızı$/, (m) => `${m[1]}× playback speed`],
  [/^(.+) · (\d+) kurs · (\d+) ders · (\d+) sınav$/, (m) => `${m[1]} · ${m[2]} courses · ${m[3]} lessons · ${m[4]} exams`],
  [/^(.+) videosunu büyüt$/, (m) => `Enlarge ${m[1]} video`],
  [/^(.+) — YouTube video oynatıcısı$/, (m) => `${m[1]} — YouTube video player`],
  [/^\/(.+) · sıra (\d+)$/, (m) => `/${m[1]} · order ${m[2]}`],
  [/^Adım (\d+) \/ (\d+)$/, (m) => `Step ${m[1]} / ${m[2]}`],
  [/^Altyazı (\d+)$/, (m) => `Subtitles ${m[1]}`],
  [/^Altyazı: (.+)$/, (m) => `Subtitles: ${m[1]}`],
  [/^Ön yüz: (.+)$/, (m) => `Front: ${m[1]}`],
  [/^Arka yüz: (.+)$/, (m) => `Back: ${m[1]}`],
  [/^Bildirimler, (\d+) okunmamış$/, (m) => `Notifications, ${m[1]} unread`],
  [/^Bölge (\d+) etiketi$/, (m) => `Region ${m[1]} label`],
  [/^Bölge: (.+)$/, (m) => `Region: ${m[1]}`],
  [/^Cihazınızda henüz sunucuya gönderilmemiş (\d+) işlem bulunuyor\. Çıkış yaparsanız bu işlemler temizlenebilir\.$/, (m) => `There are ${m[1]} operations on this device that have not been sent to the server yet. If you sign out, they may be cleared.`],
  [/^Duyuru yayınlandı · (.+)$/, (m) => `Announcement published · ${m[1]}`],
  [/^Geçme: %(\d+)$/, (m) => `Pass: ${m[1]}%`],
  [/^Güncelleme sunucusu yanıt vermedi \((\d+)\)\.$/, (m) => `The update server did not respond (${m[1]}).`],
  [/^Kursu tamamlamak için (\d+) gereksinim kaldı\. Aşağıdaki kontrol listesini inceleyin\.$/, (m) => `${m[1]} requirements remain to complete the course. Review the checklist below.`],
  [/^Onay ifadesi \((.+)\)$/, (m) => `Confirmation phrase (${m[1]})`],
  [/^Sağ (\d+)$/, (m) => `Right ${m[1]}`],
  [/^Sol (\d+)$/, (m) => `Left ${m[1]}`],
  [/^Seçili konum: X %(\d+), Y %(\d+)$/, (m) => `Selected location: X ${m[1]}%, Y ${m[2]}%`],
  [/^En az (\d+), en fazla (\d+) seçenek belirlemelisiniz\.$/, (m) => `Select at least ${m[1]} and at most ${m[2]} options.`],
  [/^Soru (\d+) için tek doğru seçenek gerekli\.$/, (m) => `Question ${m[1]} requires exactly one correct option.`],
  [/^Soru (\d+) için en az bir doğru seçenek gerekli\.$/, (m) => `Question ${m[1]} requires at least one correct option.`],
  [/^Soru (\d+) için başlık gerekli\.$/, (m) => `Question ${m[1]} requires a title.`],
  [/^Soru (\d+) için en az iki eşleştirme gerekli\.$/, (m) => `Question ${m[1]} requires at least two pairs.`],
  [/^Soru (\d+) için görsel ve bölgeler gerekli\.$/, (m) => `Question ${m[1]} requires an image and regions.`],
  [/^Soru (\d+) için kabul edilen cevap gerekli\.$/, (m) => `Question ${m[1]} requires an accepted answer.`],
  [/^Soru (\d+) için tek doğru bölge gerekli\.$/, (m) => `Question ${m[1]} requires exactly one correct region.`],
  [/^Soru (\d+) türü desteklenmiyor\.$/, (m) => `Question type ${m[1]} is not supported.`],
  [/^Süre: (\d+) dk$/, (m) => `Duration: ${m[1]} min`],
  [/^Sınav kaydedildi: (\d+) soru\.$/, (m) => `Assessment saved: ${m[1]} questions.`],
  [/^Final kaydedildi: (\d+) soru\. Yayınlamayı unutmayın\.$/, (m) => `Final saved: ${m[1]} questions. Don’t forget to publish.`],
  [/^Tekrar gönder \((\d+) sn\)$/, (m) => `Resend (${m[1]}s)`],
  [/^Verileriniz oluşturuldu: (.+)$/, (m) => `Your data was generated: ${m[1]}`],
  [/^Vurgularım \((\d+)\)$/, (m) => `My highlights (${m[1]})`],
  [/^Yanıt en fazla (\d+) karakter olabilir\.$/, (m) => `The answer can be at most ${m[1]} characters.`],
  [/^Yoğunluk ([\d.]+)$/, (m) => `Intensity ${m[1]}`],
  [/^v(.+) geri yüklendi\.$/, (m) => `v${m[1]} restored.`],
  [/^İçerik kaydedildi \((\d+) blok\)\.$/, (m) => `Content saved (${m[1]} blocks).`],
  [/^"(.+)" Öğrenci kataloğundan gizlenir ve yeni katılım kabul etmez\. Mevcut öğrenci ilerlemesi korunur\.$/, (m) => `“${m[1]}” will be hidden from the student catalog and will not accept new enrollments. Existing student progress is preserved.`],
  [/^"(.+)" için eşleşen kurs bulunamadı\.$/, (m) => `No matching courses found for “${m[1]}”.`],
  [/^(.+), şu anda kullanılamıyor$/, (m) => `${m[1]} is currently unavailable`],
  [/^(\d+)\/(\d+) yayında$/, (m) => `${m[1]}/${m[2]} published`],
];

function translateDynamic(value: string): string | null {
  for (const [pattern, replacer] of DYNAMIC_RULES) {
    const match = value.match(pattern);
    if (match) return replacer(match);
  }
  return null;
}

function applyDateWords(value: string): string {
  let next = value;
  for (const [pattern, replacement] of MONTH_DAYS) {
    next = next.replace(pattern, replacement);
  }
  return next;
}

/**
 * Translates a Turkish UI literal to English. Unknown strings fall back to the
 * source so course content and user-authored text are never altered.
 */
export function translateText(value: string, language: AppLanguage = current): string {
  if (language !== 'en' || value.length === 0) return value;
  const exact = EN_STRINGS[value];
  if (exact) return exact;

  const leading = value.match(/^\s*/)?.[0] ?? '';
  const trailing = value.match(/\s*$/)?.[0] ?? '';
  const trimmed = value.trim();
  if (trimmed !== value) {
    const trimmedExact = EN_STRINGS[trimmed];
    if (trimmedExact) return `${leading}${trimmedExact}${trailing}`;
    const dynamic = translateDynamic(trimmed);
    if (dynamic) return `${leading}${dynamic}${trailing}`;
  }

  const dynamic = translateDynamic(value);
  if (dynamic) return dynamic;

  const withDates = applyDateWords(value);
  return withDates !== value ? withDates : value;
}

export function translateProps<T extends { placeholder?: string; accessibilityLabel?: string }>(
  props: T,
  language: AppLanguage,
): T {
  if (language !== 'en') return props;
  return {
    ...props,
    placeholder: props.placeholder ? translateText(props.placeholder, language) : props.placeholder,
    accessibilityLabel: props.accessibilityLabel
      ? translateText(props.accessibilityLabel, language)
      : props.accessibilityLabel,
  };
}
