import { EN_STRINGS } from '@/localization/en';
import { getLanguage, setLanguage, translateText } from '@/localization/languageStore';

describe('localization', () => {
  afterEach(async () => {
    await setLanguage('tr');
  });

  it('keeps Turkish text untouched in the default language', () => {
    expect(translateText('Kursları Keşfet', 'tr')).toBe('Kursları Keşfet');
  });

  it('translates exact UI strings to English', () => {
    expect(translateText('Kursları Keşfet', 'en')).toBe('Explore Courses');
    expect(translateText('Giriş Yap', 'en')).toBe('Sign In');
    expect(translateText('Devam Et', 'en')).toBe('Continue');
  });

  it('translates dynamic lesson, module and duration counters', () => {
    expect(translateText('3 ders', 'en')).toBe('3 lessons');
    expect(translateText('1 ders', 'en')).toBe('1 lesson');
    expect(translateText('4 modül', 'en')).toBe('4 modules');
    expect(translateText('2 sa 15 dk', 'en')).toBe('2 hr 15 min');
    expect(translateText('45 dk', 'en')).toBe('45 min');
  });

  it('translates embedded Turkish month and day names', () => {
    expect(translateText('Aralık 2026', 'en')).toBe('December 2026');
    expect(translateText('4 Aralık 2026', 'en')).toBe('4 December 2026');
    expect(translateText('Pazartesi', 'en')).toBe('Monday');
  });

  it('translates dynamic sentences and accessibility labels', () => {
    expect(translateText('Geçme: %70', 'en')).toBe('Pass: 70%');
    expect(translateText('Süre: 45 dk', 'en')).toBe('Duration: 45 min');
    expect(translateText('Adım 2 / 5', 'en')).toBe('Step 2 / 5');
    expect(translateText('3. çifti sil', 'en')).toBe('Delete pair 3');
    expect(translateText('Vurgularım (4)', 'en')).toBe('My highlights (4)');
    expect(translateText('Altyazı: Türkçe', 'en')).toBe('Subtitles: Türkçe');
    expect(translateText('Kursu tamamlamak için 2 gereksinim kaldı. Aşağıdaki kontrol listesini inceleyin.', 'en')).toBe(
      '2 requirements remain to complete the course. Review the checklist below.',
    );
    expect(translateText('12/45 yayında', 'en')).toBe('12/45 published');
    expect(translateText('E-posta veya parola hatalı.', 'en')).toBe('Incorrect email or password.');
    expect(translateText('Parolanızı girin', 'en')).toBe('Enter your password');
    expect(translateText('1 kurs', 'en')).toBe('1 course');
    expect(translateText('Başlangıç · 5 sa 20 dk', 'en')).toBe('Beginner · 5 hr 20 min');
    expect(translateText('Daha önce yüklenen talepleriniz gösterilmeye devam ediyor.', 'en'))
      .toBe('Your previously loaded requests are still shown.');
    expect(translateText('Çevrimdışısınız; daha önce yüklenen destek talepleri gösteriliyor.', 'en'))
      .toBe('You are offline; previously loaded support requests are shown.');
  });

  it('never alters unknown content such as course titles or user text', () => {
    const source = 'Siber Güvenliğe Giriş';
    expect(translateText(source, 'en')).toBe(source);
  });

  it('publishes language changes to subscribers and resets cleanly', async () => {
    expect(getLanguage()).toBe('tr');
    await setLanguage('en');
    expect(getLanguage()).toBe('en');
    await setLanguage('tr');
    expect(getLanguage()).toBe('tr');
  });

  it('has a non-empty English value for every dictionary key', () => {
    const entries = Object.entries(EN_STRINGS);
    expect(entries.length).toBeGreaterThan(300);
    for (const [key, value] of entries) {
      expect(key.trim().length).toBeGreaterThan(0);
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });
});
