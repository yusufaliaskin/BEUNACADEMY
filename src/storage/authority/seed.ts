import python from '../../../content/courses/python-temelleri.json';
import web from '../../../content/courses/web-gelistirme.json';
import sql from '../../../content/courses/sql-veritabani.json';
import security from '../../../content/courses/siber-guvenlik.json';
import ai from '../../../content/courses/yapay-zeka-temelleri.json';
import {
  CourseManifestSchema,
  compileQuestionExplanation,
  validateCatalogManifests,
  type CourseManifest,
} from '../../../content/catalog.schema';
import type { SqliteExecutor } from '../sqlite/driver';

export interface AuthoritySeedCounts {
  readonly categories: number;
  readonly courses: number;
  readonly modules: number;
  readonly lessons: number;
  readonly quizzes: number;
  readonly questions: number;
}

/**
 * This development seed contains private quiz keys and explanations. They must
 * remain behind trusted repository methods and never enter public/student DTOs.
 */
export function loadValidatedAuthorityManifests(): readonly CourseManifest[] {
  const manifests = [python, web, sql, security, ai].map((value) =>
    CourseManifestSchema.parse(value),
  );
  const report = validateCatalogManifests(manifests);
  if (!report.valid) throw new Error(`Authority content seed rejected: ${report.errors.join('; ')}`);
  if (report.stats.courses !== 5 || report.stats.modules !== 15 || report.stats.lessons !== 30 || report.stats.quizzes !== 15 || report.stats.questions < 60) {
    throw new Error('Authority content seed does not meet the approved catalog counts');
  }
  return manifests;
}

interface SeedKey {
  readonly sql: string;
  readonly values: readonly (string | number | null)[];
}

async function insertSeedRow(
  tx: SqliteExecutor,
  table: string,
  columns: readonly string[],
  values: readonly (string | number | null)[],
  keys: readonly SeedKey[],
  stableFields: Readonly<Record<string, string | number | null>>,
  label: string,
  primaryField = 'id',
): Promise<void> {
  const clauses = [`${primaryField} = ?`, ...keys.map((key) => `(${key.sql})`)];
  const params = [values[0]!, ...keys.flatMap((key) => [...key.values])];
  const candidates = await tx.all<Record<string, unknown>>(
    `SELECT * FROM ${table} WHERE ${clauses.join(' OR ')}`,
    params,
  );
  if (candidates.some((candidate) =>
    Object.entries(stableFields).some(([field, value]) => candidate[field] !== value),
  ) || candidates.length > 1) {
    throw new Error(`Authority seed identity collision for ${label}`);
  }
  if (candidates.length === 1) return; // Same stable identity: retain intentional local edits.
  await tx.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    values,
  );
}

async function insertSeedLessonBlock(
  tx: SqliteExecutor,
  lessonId: string,
  block: { readonly id: string; readonly type: string; readonly position: number; readonly payload: unknown },
): Promise<void> {
  const byId = await tx.get<{ present: number }>(
    'SELECT 1 AS present FROM local_lesson_blocks WHERE id = ?', [block.id],
  );
  if (byId) return;
  // A studio/local block already occupying this slot is an intentional edit: never overwrite it.
  const bySlot = await tx.get<{ id: string }>(
    'SELECT id FROM local_lesson_blocks WHERE lesson_id = ? AND position = ?', [lessonId, block.position],
  );
  if (bySlot) return;
  await tx.run(
    'INSERT INTO local_lesson_blocks (id, lesson_id, type, position, payload_json) VALUES (?, ?, ?, ?, ?)',
    [block.id, lessonId, block.type, block.position, JSON.stringify(block.payload)],
  );
}

async function insertManifest(tx: SqliteExecutor, manifest: CourseManifest, seededAt: string): Promise<void> {
  const { category, course } = manifest;
  const estimatedMinutes = manifest.modules.reduce(
    (sum, module) => sum + module.lessons.reduce((lessonSum, lesson) => lessonSum + lesson.estimatedMinutes, 0),
    0,
  );
  await insertSeedRow(tx, 'local_categories',
    ['id', 'slug', 'name', 'description', 'accent', 'artwork_key', 'position'],
    [category.id, category.slug, category.name, category.description, category.accent, category.artworkKey, category.position],
    [{ sql: 'slug = ?', values: [category.slug] }, { sql: 'position = ?', values: [category.position] }],
    { id: category.id, slug: category.slug, position: category.position }, `category ${category.id}`);
  await insertSeedRow(tx, 'local_courses',
    ['id', 'category_id', 'slug', 'title', 'subtitle', 'description', 'cover_key', 'difficulty', 'language',
      'estimated_minutes', 'outcomes_json', 'prerequisites_json', 'skills_json', 'target_audience',
      'instructor_name', 'instructor_title', 'published', 'content_version', 'created_at', 'updated_at'],
    [course.id, category.id, course.slug, course.title, course.subtitle, course.description, course.coverKey,
      course.difficulty, course.language, estimatedMinutes, JSON.stringify(course.outcomes),
      JSON.stringify(course.prerequisites), JSON.stringify(course.skills), course.targetAudience,
      course.instructorName, course.instructorTitle, Number(course.published), course.contentVersion, seededAt, seededAt],
    [{ sql: 'slug = ?', values: [course.slug] }],
    { id: course.id, category_id: category.id, slug: course.slug }, `course ${course.id}`);

  for (const module of manifest.modules) {
    await insertSeedRow(tx, 'local_modules', ['id', 'course_id', 'name', 'description', 'position'],
      [module.id, course.id, module.name, module.description, module.position],
      [{ sql: 'course_id = ? AND position = ?', values: [course.id, module.position] }],
      { id: module.id, course_id: course.id, position: module.position }, `module ${module.id}`);
    for (const lesson of module.lessons) {
      await insertSeedRow(tx, 'local_lessons',
        ['id', 'module_id', 'title', 'type', 'estimated_minutes', 'objective', 'completion_rule', 'preview', 'position', 'xp_reward'],
        [lesson.id, module.id, lesson.title, lesson.type, lesson.estimatedMinutes, lesson.objective,
          lesson.completionRule, Number(lesson.preview), lesson.position, lesson.xpReward],
        [{ sql: 'module_id = ? AND position = ?', values: [module.id, lesson.position] }],
        { id: lesson.id, module_id: module.id, position: lesson.position }, `lesson ${lesson.id}`);
      // A lesson that studio has rewritten owns its block list: seeding must not re-add or reorder it.
      const localBlock = await tx.get<{ count: number }>(
        "SELECT COUNT(*) AS count FROM local_lesson_blocks WHERE lesson_id = ? AND id NOT LIKE 'blk-beun-%'",
        [lesson.id],
      );
      const adminManaged = Number(localBlock?.count ?? 0) > 0;
      if (!adminManaged) {
        for (const block of lesson.blocks) {
          await insertSeedLessonBlock(tx, lesson.id, block);
        }
      }
      for (const asset of lesson.assets) {
        await insertSeedRow(tx, 'local_lesson_assets', ['id', 'lesson_id', 'kind', 'uri', 'bytes', 'checksum', 'version'],
          [asset.id, lesson.id, asset.kind, asset.uri, asset.bytes, asset.checksum, asset.version], [],
          { id: asset.id, lesson_id: lesson.id }, `lesson asset ${asset.id}`);
      }
      if (!lesson.quiz) continue;
      const quiz = lesson.quiz;
      await insertSeedRow(tx, 'local_quizzes',
        ['id', 'lesson_id', 'course_id', 'title', 'description', 'quiz_version', 'pass_percent', 'xp_reward', 'position', 'time_limit_seconds'],
        [quiz.id, lesson.id, course.id, quiz.title, quiz.description, quiz.quizVersion, quiz.passPercent, quiz.xpReward, quiz.position, quiz.timeLimitSeconds],
        [{ sql: 'lesson_id = ?', values: [lesson.id] }, { sql: 'course_id = ? AND position = ?', values: [course.id, quiz.position] }],
        { id: quiz.id, lesson_id: lesson.id, course_id: course.id, position: quiz.position }, `quiz ${quiz.id}`);
      for (const question of quiz.questions) {
        await insertSeedRow(tx, 'local_questions',
          ['id', 'quiz_id', 'type', 'prompt', 'payload_json', 'points', 'position'],
          [question.id, quiz.id, question.type, question.prompt, JSON.stringify(question.payload), question.points, question.position],
          [{ sql: 'quiz_id = ? AND position = ?', values: [quiz.id, question.position] }],
          { id: question.id, quiz_id: quiz.id, type: question.type, position: question.position }, `question ${question.id}`);
        await insertSeedRow(tx, 'local_private_question_details', ['question_id', 'explanation'],
          [question.id, compileQuestionExplanation(question)], [], { question_id: question.id }, `question detail ${question.id}`, 'question_id');
        for (const option of question.options) {
          await insertSeedRow(tx, 'local_private_answers',
            ['id', 'question_id', 'label', 'is_correct', 'match_key', 'position'],
            [option.id, question.id, option.label, Number(option.isCorrect), option.matchKey, option.position],
            [{ sql: 'question_id = ? AND position = ?', values: [question.id, option.position] }],
            { id: option.id, question_id: question.id, position: option.position }, `quiz option ${option.id}`);
        }
      }
    }
  }
}

interface SeedLearningPath {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly level: 'beginner' | 'intermediate';
  readonly position: number;
  readonly courseSlugs: readonly string[];
  readonly purpose: string;
  readonly audience: string;
  readonly prerequisites: readonly string[];
  readonly skills: readonly string[];
  readonly nextSteps: string;
}

/**
 * Two paths built strictly from the five real published courses. Rows are
 * idempotent; a path only becomes published when it still links a course.
 */
const SEED_LEARNING_PATHS: readonly SeedLearningPath[] = [
  {
    id: 'path-yazilim-temelleri',
    slug: 'yazilim-temelleri',
    title: 'Yazılım Geliştirme Temelleri',
    subtitle: 'Python ve web ile ilk uygulamalarınızı üretin',
    description:
      'Programlamaya Python ile başlayıp tarayıcıda çalışan sayfalar üretin. Bu yol, sıfırdan başlayanlar için iki kursun yazılı derslerini, video anlatımlarını ve değerlendirmelerini sırayla birleştirir.',
    level: 'beginner',
    position: 1,
    courseSlugs: ['python-temelleri', 'web-gelistirme'],
    purpose: 'Programlama ve web geliştirmenin temel iki ayağını sırayla kazandırmak.',
    audience: 'Daha önce kod yazmamış üniversite öğrencileri ve kariyer değiştirenler.',
    prerequisites: ['Temel bilgisayar kullanımı'],
    skills: [
      'Python ile değişken, döngü ve fonksiyon yazmak',
      'HTML ve CSS ile sayfa yapısı kurmak',
      'Tarayıcıda çalışan basit bir web sayfası üretmek',
    ],
    nextSteps: 'Veri ve Dijital Güvenlik yoluna geçerek veritabanı ve güvenlik becerileri ekleyin.',
  },
  {
    id: 'path-veri-guvenlik',
    slug: 'veri-ve-guvenlik',
    title: 'Veri ve Dijital Güvenlik',
    subtitle: 'SQL, siber güvenlik ve yapay zekâ ile veri odaklı düşünün',
    description:
      'İlişkisel veritabanı sorgularından dijital güvenlik alışkanlıklarına ve yapay zekâ okuryazarlığına uzanan üç kursluk orta seviye yol. Her kursun kendi sınavıyla ilerleme doğrulanır.',
    level: 'intermediate',
    position: 2,
    courseSlugs: ['sql-veritabani', 'siber-guvenlik', 'yapay-zeka-temelleri'],
    purpose: 'Veri okuryazarlığı, dijital güvenlik farkındalığı ve yapay zekâ temellerini birleştirmek.',
    audience: 'Temel programlama deneyimi olan öğrenciler.',
    prerequisites: ['Temel bilgisayar kullanımı', 'Programlama temelleri (önerilir)'],
    skills: [
      'İlişkisel veritabanında sorgu yazmak',
      'Güvenli parola ve kimlik doğrulama alışkanlıkları',
      'Yapay zekâ çıktısını eleştirel değerlendirmek',
    ],
    nextSteps: 'İleri veri ve güvenlik kursları eklendiğinde bu yolu genişletin.',
  },
];

async function seedLearningPaths(tx: SqliteExecutor, seededAt: string): Promise<void> {
  for (const path of SEED_LEARNING_PATHS) {
    await tx.run(
      `INSERT OR IGNORE INTO local_learning_paths
         (id, slug, title, subtitle, description, level, estimated_minutes, published, position, revision,
          purpose, audience, prerequisites_json, skills_json, next_steps, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      [
        path.id, path.slug, path.title, path.subtitle, path.description, path.level, path.position,
        path.purpose, path.audience, JSON.stringify(path.prerequisites), JSON.stringify(path.skills),
        path.nextSteps, seededAt, seededAt,
      ],
    );
    // Metadata is written only while untouched, so admin edits are never overwritten.
    await tx.run(
      `UPDATE local_learning_paths
       SET purpose = ?, audience = ?, prerequisites_json = ?, skills_json = ?, next_steps = ?
       WHERE id = ? AND purpose = ''`,
      [
        path.purpose, path.audience, JSON.stringify(path.prerequisites), JSON.stringify(path.skills),
        path.nextSteps, path.id,
      ],
    );
    for (const [index, slug] of path.courseSlugs.entries()) {
      await tx.run(
        `INSERT OR IGNORE INTO local_learning_path_courses (path_id, course_id, position)
         SELECT ?, id, ? FROM local_courses WHERE slug = ?`,
        [path.id, index + 1, slug],
      );
    }
    const linked = await tx.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM local_learning_path_courses WHERE path_id = ?', [path.id],
    );
    if (Number(linked?.total ?? 0) === 0) continue;
    await tx.run(
      `UPDATE local_learning_paths
       SET published = 1,
           estimated_minutes = (
             SELECT COALESCE(SUM(c.estimated_minutes), 0)
             FROM local_learning_path_courses lpc JOIN local_courses c ON c.id = lpc.course_id
             WHERE lpc.path_id = ?
           )
       WHERE id = ?`,
      [path.id, path.id],
    );
  }
}

interface SeedMiniProject {
  readonly slug: string;
  readonly courseSlug: string;
  readonly title: string;
  readonly description: string;
  readonly level: 'beginner' | 'intermediate';
  readonly minutes: number;
  readonly goals: readonly string[];
  readonly requirements: readonly string[];
  readonly steps: readonly { readonly title: string; readonly description: string }[];
  readonly starterCode: string;
  readonly starterLanguage: string;
  readonly hints: readonly string[];
  readonly expectedOutput: string;
  readonly solutionCode: string;
  readonly solutionLanguage: string;
  readonly checklist: readonly string[];
}

const SEED_MINI_PROJECTS: readonly SeedMiniProject[] = [
  {
    slug: 'python-hesap-makinesi',
    courseSlug: 'python-temelleri',
    title: 'Python Hesap Makinesi',
    description: 'Dört işlem yapan, sıfıra bölmeyi reddeden ve geçersiz girdide kullanıcıyı uyaran küçük bir hesap makinesi yazın.',
    level: 'beginner', minutes: 60,
    goals: ['input() ile sayı okumak', 'if/elif ile işlem seçmek', 'Hatalı girdiyi yakalamak'],
    requirements: ['Python 3 kurulu olmalı', 'Terminal kullanımı', 'Temel değişken bilgisi'],
    steps: [
      { title: 'Girdi al', description: 'İki sayıyı float() ile okuyun; ValueError durumunda kullanıcıya anlaşılır mesaj verin.' },
      { title: 'İşlem seç', description: '+, -, * ve / için seçim alın; tanınmayan işlemde yeniden sorun.' },
      { title: 'Bölmeyi koru', description: 'Bölen 0 ise hesaplama yapmadan uyarın.' },
      { title: 'Sonucu yazdır', description: 'Sonucu iki ondalık basamakla biçimlendirin.' },
    ],
    starterCode: 'def hesapla(a, b, islem):\n    # TODO: işlemi uygula\n    pass\n\nprint(hesapla(8, 4, "*"))',
    starterLanguage: 'python',
    hints: ['float("abc") ValueError fırlatır.', 'Bölmede önce b == 0 kontrolü yapın.', 'f"{sonuc:.2f}" iki ondalık basamak verir.'],
    expectedOutput: '8.00',
    solutionCode: 'def hesapla(a, b, islem):\n    if islem == "+":\n        return a + b\n    if islem == "-":\n        return a - b\n    if islem == "*":\n        return a * b\n    if islem == "/":\n        if b == 0:\n            raise ValueError("Sıfıra bölünemez")\n        return a / b\n    raise ValueError("Geçersiz işlem")\n\nprint(f"{hesapla(8, 4, \'*\'):.2f}")',
    solutionLanguage: 'python',
    checklist: ['İki sayı okunuyor', 'Dört işlem çalışıyor', 'Sıfıra bölme engelleniyor', 'Geçersiz girdi uyarı veriyor'],
  },
  {
    slug: 'python-not-hesaplama',
    courseSlug: 'python-temelleri',
    title: 'Öğrenci Not Hesaplama',
    description: 'Vize ve final notlarını ağırlıklandırıp harf notuna çeviren, geçme durumunu bildiren bir program yazın.',
    level: 'beginner', minutes: 75,
    goals: ['Liste ve döngü kullanmak', 'Ağırlıklı ortalama hesaplamak', 'Koşullarla harf notu üretmek'],
    requirements: ['Temel döngü bilgisi', 'Liste kullanımı', 'Koşul ifadeleri'],
    steps: [
      { title: 'Notları topla', description: 'En az üç dersin vize/final notunu bir sözlükte tutun.' },
      { title: 'Ortalama hesapla', description: 'Vize %40, final %60 ağırlığıyla ders ortalaması üretin.' },
      { title: 'Harf notu ver', description: '90+ AA, 80+ BA, 70+ BB, 60+ CB, 50+ CC, altı FF eşlemesini uygulayın.' },
      { title: 'Özet yazdır', description: 'Her ders için ortalama ve harf notunu satır satır yazdırın.' },
    ],
    starterCode: 'dersler = {"Matematik": (70, 80), "Fizik": (55, 60)}\nfor ad, (vize, final) in dersler.items():\n    # TODO: ortalama ve harf notu\n    pass',
    starterLanguage: 'python',
    hints: ['dict.items() anahtar-değer çiftleri verir.', 'Ortalama = vize*0.4 + final*0.6.', 'Harf notunu fonksiyona taşımak tekrarı azaltır.'],
    expectedOutput: 'Matematik 76.0 BA\nFizik 58.0 CC',
    solutionCode: 'def harf_notu(ortalama):\n    for sinir, harf in [(90, "AA"), (80, "BA"), (70, "BB"), (60, "CB"), (50, "CC")]:\n        if ortalama >= sinir:\n            return harf\n    return "FF"\n\ndersler = {"Matematik": (70, 80), "Fizik": (55, 60)}\nfor ad, (vize, final) in dersler.items():\n    ortalama = vize * 0.4 + final * 0.6\n    print(ad, ortalama, harf_notu(ortalama))',
    solutionLanguage: 'python',
    checklist: ['Ağırlıklar %40/%60 uygulanıyor', 'Harf notu eşlemesi doğru', 'Eşik değerleri sınırda doğru', 'Çıktı ders adıyla yazdırılıyor'],
  },
  {
    slug: 'python-veri-isleme',
    courseSlug: 'python-temelleri',
    title: 'Basit Veri İşleme',
    description: 'Bir metin dosyasındaki satırları okuyup boş satırları atan, tekrarları sayan küçük bir rapor üretin.',
    level: 'beginner', minutes: 90,
    goals: ['Dosya okumak', 'Sözlükle sayım yapmak', 'Sıralı rapor üretmek'],
    requirements: ['Dosya yolu kavramı', 'Sözlük kullanımı', 'sorted() bilgisi'],
    steps: [
      { title: 'Dosyayı aç', description: 'with open(...) kalıbıyla satırları okuyun.' },
      { title: 'Temizle', description: 'strip() sonrası boş kalan satırları atlayın.' },
      { title: 'Say', description: 'Her satırı sözlükte anahtar yapıp sayacı artırın.' },
      { title: 'Raporla', description: 'Sayıya göre azalan sıralayıp ilk beşi yazdırın.' },
    ],
    starterCode: 'from collections import Counter\n\ndef rapor(satirlar):\n    # TODO: temizle, say, sırala\n    pass\n\nprint(rapor(["elma", "armut", "", "elma"]))',
    starterLanguage: 'python',
    hints: ['Counter en kısa sayım yoludur.', 'Counter.most_common(5) sıralı liste verir.', 'with bloğu dosyayı otomatik kapatır.'],
    expectedOutput: "[('elma', 2), ('armut', 1)]",
    solutionCode: 'from collections import Counter\n\ndef rapor(satirlar):\n    temiz = [satir.strip() for satir in satirlar if satir.strip()]\n    return Counter(temiz).most_common(5)\n\nprint(rapor(["elma", "armut", "", "elma"]))',
    solutionLanguage: 'python',
    checklist: ['Boş satırlar atlanıyor', 'Sayım doğru', 'Azalan sıralama uygulanıyor', 'İlk beş satırla sınırlı'],
  },
  {
    slug: 'web-portfolyo',
    courseSlug: 'web-gelistirme',
    title: 'Responsive Kişisel Portföy',
    description: 'Tek sayfalık, mobilde tek kolona inen ve gerçek bağlantılar içeren bir portföy sayfası oluşturun.',
    level: 'beginner', minutes: 90,
    goals: ['Semantik HTML kurmak', 'Flex/Grid ile responsive düzen', 'Erişilebilir bağlantılar'],
    requirements: ['HTML temelleri', 'CSS seçicileri', 'Bir tarayıcı'],
    steps: [
      { title: 'İskelet', description: 'header, main ve footer bölümlerini semantik etiketlerle kurun.' },
      { title: 'Projeler', description: 'Her proje kartını başlık, kısa açıklama ve gerçek bağlantı ile yazın.' },
      { title: 'Düzen', description: 'Grid ile geniş ekranda 2 kolon, 640px altında 1 kolon kullanın.' },
      { title: 'Kontrol', description: 'Klavye ile tüm bağlantılara erişilebildiğini doğrulayın.' },
    ],
    starterCode: '<main>\n  <section class="projects">\n    <!-- TODO: proje kartları -->\n  </section>\n</main>\n<style>\n.projects { display: grid; gap: 16px; }\n</style>',
    starterLanguage: 'html',
    hints: ['grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)) esnek kolon verir.', 'Her kartta <a> gerçek bir adrese gitmeli.', 'img etiketlerinde alt metni zorunlu tutun.'],
    expectedOutput: 'Masaüstünde iki kolon, telefonda tek kolon; tüm bağlantılar klavye ile erişilebilir.',
    solutionCode: '<main>\n  <section class="projects">\n    <article><h2>Proje A</h2><p>Kısa açıklama</p><a href="https://example.com/a">İncele</a></article>\n    <article><h2>Proje B</h2><p>Kısa açıklama</p><a href="https://example.com/b">İncele</a></article>\n  </section>\n</main>\n<style>\n.projects { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }\n</style>',
    solutionLanguage: 'html',
    checklist: ['Semantik bölümler var', 'Mobil tek kolon', 'Bağlantılar gerçek adresli', 'Klavye erişimi çalışıyor'],
  },
  {
    slug: 'web-landing',
    courseSlug: 'web-gelistirme',
    title: 'HTML/CSS Landing Page',
    description: 'Başlık, özellik listesi ve çağrı düğmesi olan temiz bir tanıtım sayfası üretin.',
    level: 'beginner', minutes: 60,
    goals: ['Tipografi hiyerarşisi', 'Boşluk sistemi', 'Tek çağrı eylemi'],
    requirements: ['HTML/CSS temelleri', 'Renk kontrastı bilgisi'],
    steps: [
      { title: 'Hero', description: 'Tek cümlelik değer önerisi ve tek CTA ekleyin.' },
      { title: 'Özellikler', description: 'Üç maddeyi eşit genişlikte kartlara yerleştirin.' },
      { title: 'Boşluk', description: 'Bölümler arasında tutarlı dikey boşluk kullanın.' },
      { title: 'Kontrast', description: 'Metin/arka plan kontrastını 4.5:1 üstünde tutun.' },
    ],
    starterCode: '<section class="hero">\n  <h1>Başlık</h1>\n  <a class="cta" href="#kayit">Başla</a>\n</section>',
    starterLanguage: 'html',
    hints: ['clamp() ile akışkan başlık boyutu kullanın.', 'CTA metni eylem odaklı olmalı.', 'Kartlarda aynı padding değerini tekrarlayın.'],
    expectedOutput: 'Hero + 3 kart; tek CTA; dar ekranda kartlar alt alta.',
    solutionCode: '<section class="hero"><h1>Ücretsiz eğitimlerle başla</h1><a class="cta" href="#kayit">Hemen katıl</a></section>\n<section class="features">\n  <article>Kolay</article><article>Hızlı</article><article>Ücretsiz</article>\n</section>',
    solutionLanguage: 'html',
    checklist: ['Tek cümlelik değer önerisi var', 'Tek CTA var', 'Kart boşlukları eşit', 'Kontrast yeterli'],
  },
  {
    slug: 'web-form-dogrulama',
    courseSlug: 'web-gelistirme',
    title: 'JavaScript Form Doğrulama',
    description: 'E-posta ve parola alanlarını gönderim öncesi doğrulayan, hataları erişilebilir biçimde gösteren form yazın.',
    level: 'intermediate', minutes: 90,
    goals: ['Form olaylarını yönetmek', 'Regex ile e-posta doğrulamak', 'ARIA ile hata duyurmak'],
    requirements: ['DOM seçicileri', 'addEventListener', 'Temel regex'],
    steps: [
      { title: 'Formu kur', description: 'label, input ve hata alanlarını aria-describedby ile bağlayın.' },
      { title: 'Doğrula', description: 'Submit olayında e-posta biçimini ve parola uzunluğunu kontrol edin.' },
      { title: 'Geri bildir', description: 'Hataları role="alert" alanına yazın, geçerliyse formu gönderin.' },
      { title: 'Test et', description: 'Boş, hatalı ve geçerli girdiyle üç senaryoyu deneyin.' },
    ],
    starterCode: '<form id="kayit">\n  <label for="eposta">E-posta</label>\n  <input id="eposta" name="eposta" />\n  <p id="hata" role="alert"></p>\n  <button type="submit">Gönder</button>\n</form>',
    starterLanguage: 'html',
    hints: ['event.preventDefault() varsayılan gönderimi durdurur.', 'input.validity API tarayıcıda hazır gelir.', 'Hata metni input ile aria-describedby üzerinden bağlanmalı.'],
    expectedOutput: 'Geçersiz e-postada hata görünür, geçerli girdide "Gönderildi" mesajı çıkar.',
    solutionCode: 'document.getElementById("kayit").addEventListener("submit", function (event) {\n  const eposta = document.getElementById("eposta").value.trim();\n  const hata = document.getElementById("hata");\n  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(eposta)) {\n    event.preventDefault();\n    hata.textContent = "Geçerli bir e-posta girin.";\n    return;\n  }\n  hata.textContent = "Gönderildi";\n});',
    solutionLanguage: 'js',
    checklist: ['Submit yakalanıyor', 'E-posta biçimi doğrulanıyor', 'Hata aria ile duyuruluyor', 'Başarı durumu görünüyor'],
  },
  {
    slug: 'sql-ogrenci-veritabani',
    courseSlug: 'sql-veritabani',
    title: 'Örnek Öğrenci Veritabanı',
    description: 'Öğrenci ve bölüm tabloları oluşturup gerçekçi kayıtlarla dolduracağınız ilk şemanızı tasarlayın.',
    level: 'beginner', minutes: 60,
    goals: ['CREATE TABLE kullanmak', 'PRIMARY/FOREIGN KEY tanımlamak', 'INSERT ile veri eklemek'],
    requirements: ['SQL temelleri', 'Bir SQLite istemcisi'],
    steps: [
      { title: 'Bölüm tablosu', description: 'id ve ad alanlarıyla bolum tablosunu oluşturun.' },
      { title: 'Öğrenci tablosu', description: 'bolum_id dış anahtarıyla ogrenci tablosunu kurun.' },
      { title: 'Veri ekle', description: 'En az iki bölüm ve üç öğrenci ekleyin.' },
      { title: 'Kontrol', description: 'SELECT ile kayıtları doğrulayın.' },
    ],
    starterCode: 'CREATE TABLE bolum (\n  id INTEGER PRIMARY KEY,\n  ad TEXT NOT NULL\n);\n-- TODO: ogrenci tablosu ve kayıtlar',
    starterLanguage: 'sql',
    hints: ['FOREIGN KEY (bolum_id) REFERENCES bolum(id).', 'TEXT alanlara NOT NULL eklemek tutarlılığı artırır.', 'INSERT INTO ... VALUES çoklu satır destekler.'],
    expectedOutput: '3 öğrenci, 2 bölüm; her öğrencinin geçerli bölümü var.',
    solutionCode: 'CREATE TABLE bolum (id INTEGER PRIMARY KEY, ad TEXT NOT NULL);\nCREATE TABLE ogrenci (\n  id INTEGER PRIMARY KEY,\n  ad TEXT NOT NULL,\n  bolum_id INTEGER NOT NULL REFERENCES bolum(id)\n);\nINSERT INTO bolum (ad) VALUES (\'Bilgisayar\'), (\'Yazılım\');\nINSERT INTO ogrenci (ad, bolum_id) VALUES (\'Ayşe\', 1), (\'Mehmet\', 2), (\'Zeynep\', 1);',
    solutionLanguage: 'sql',
    checklist: ['İki tablo var', 'Dış anahtar tanımlı', 'Kayıtlar eklendi', 'SELECT doğrulaması yapıldı'],
  },
  {
    slug: 'sql-filtre-gruplama',
    courseSlug: 'sql-veritabani',
    title: 'Filtreleme ve Gruplama',
    description: 'Sipariş verisini WHERE ile filtreleyip GROUP BY ile müşteri bazında özetleyin.',
    level: 'intermediate', minutes: 75,
    goals: ['WHERE ve HAVING ayrımı', 'GROUP BY ile toplamak', 'ORDER BY ile sıralamak'],
    requirements: ['Temel SELECT', 'Agregasyon fonksiyonları'],
    steps: [
      { title: 'Veri', description: 'siparis tablosunu müşteri, tutar ve tarih alanlarıyla oluşturun.' },
      { title: 'Filtre', description: 'Yalnız son 30 günü WHERE ile seçin.' },
      { title: 'Grupla', description: 'Müşteri başına toplam tutarı hesaplayın.' },
      { title: 'Sırala', description: 'Toplam tutara göre azalan sıralayın.' },
    ],
    starterCode: 'SELECT musteri, SUM(tutar) AS toplam\nFROM siparis\n-- TODO: filtre ve gruplama\nGROUP BY musteri;',
    starterLanguage: 'sql',
    hints: ['WHERE gruplamadan önce, HAVING sonra çalışır.', 'SUM(tutar) toplamı verir.', 'ORDER BY 2 DESC ikinci kolona göre sıralar.'],
    expectedOutput: 'Müşteri başına toplam tutar, en yüksekten alta.',
    solutionCode: 'SELECT musteri, SUM(tutar) AS toplam\nFROM siparis\nWHERE tarih >= date(\'now\', \'-30 days\')\nGROUP BY musteri\nORDER BY toplam DESC;',
    solutionLanguage: 'sql',
    checklist: ['WHERE tarih filtresi var', 'GROUP BY müşteri', 'SUM toplamı doğru', 'Azalan sıralama var'],
  },
  {
    slug: 'sql-join-sorgulari',
    courseSlug: 'sql-veritabani',
    title: 'JOIN Sorguları',
    description: 'Öğrenci ve bölüm tablolarını birleştirip bölüm bazında öğrenci sayısını raporlayın.',
    level: 'intermediate', minutes: 90,
    goals: ['INNER JOIN kullanmak', 'LEFT JOIN ile boş grupları görmek', 'COUNT ile saymak'],
    requirements: ['İlişkisel şema bilgisi', 'Önceki projeden tablolar'],
    steps: [
      { title: 'Birleştir', description: 'ogrenci ve bolum tablolarını INNER JOIN ile bağlayın.' },
      { title: 'Say', description: 'Bölüm adı başına COUNT(*) hesaplayın.' },
      { title: 'Boş bölüm', description: 'LEFT JOIN ile öğrencisi olmayan bölümü de gösterin.' },
      { title: 'Yorumla', description: 'Sonucu bölüm adına göre sıralayın.' },
    ],
    starterCode: 'SELECT b.ad, COUNT(o.id) AS ogrenci_sayisi\nFROM bolum b\n-- TODO: JOIN\nGROUP BY b.ad;',
    starterLanguage: 'sql',
    hints: ['LEFT JOIN bütün bölümleri korur.', 'COUNT(o.id) NULL satırları saymaz.', 'COALESCE ile 0 gösterilebilir.'],
    expectedOutput: 'Bilgisayar 2, Yazılım 1, Tarih 0 gibi satırlar.',
    solutionCode: 'SELECT b.ad, COUNT(o.id) AS ogrenci_sayisi\nFROM bolum b\nLEFT JOIN ogrenci o ON o.bolum_id = b.id\nGROUP BY b.ad\nORDER BY b.ad;',
    solutionLanguage: 'sql',
    checklist: ['JOIN anahtarı doğru', 'LEFT JOIN boş grubu gösteriyor', 'Sayım doğru', 'Sıralama eklendi'],
  },
  {
    slug: 'sec-parola-politikasi',
    courseSlug: 'siber-guvenlik',
    title: 'Güvenli Parola Politikası Analizi',
    description: 'Verilen parola listesini ölçütlerle değerlendirip zayıf parolaları gerekçeleriyle raporlayın.',
    level: 'beginner', minutes: 60,
    goals: ['Parola gücü ölçütleri', 'Yaygın hataları tanımak', 'Gerekçeli rapor yazmak'],
    requirements: ['Metin düzenleyici', 'Temel güvenlik farkındalığı'],
    steps: [
      { title: 'Ölçüt belirle', description: 'Uzunluk, çeşitlilik ve yaygın parola listesi kontrolü tanımlayın.' },
      { title: 'Değerlendir', description: 'En az beş parolayı ölçütlere göre puanlayın.' },
      { title: 'Gerekçele', description: 'Her zayıf parola için kısa neden yazın.' },
      { title: 'Öneri ver', description: 'Her parola için güvenli alternatif yaklaşımı belirtin.' },
    ],
    starterCode: 'parolalar = ["123456", "Beun2024!", "parola", "Tr!9xLq2#v", "qwerty"]\n# TODO: her parolayı değerlendir',
    starterLanguage: 'python',
    hints: ['Uzunluk < 12 zayıf sayılabilir.', 'Sözlük kelimeleri tek başına yetersizdir.', 'Parola yöneticisi önerisi gerçekçi bir çözümdür.'],
    expectedOutput: 'Her parola için güç etiketi ve gerekçe satırı.',
    solutionCode: 'YAYGIN = {"123456", "parola", "qwerty"}\nfor parola in ["123456", "Beun2024!", "parola", "Tr!9xLq2#v", "qwerty"]:\n    zayif = parola.lower() in YAYGIN or len(parola) < 12\n    print(parola, "ZAYIF" if zayif else "GÜÇLÜ", "yaygın/kısa" if zayif else "uzun ve özgün")',
    solutionLanguage: 'python',
    checklist: ['Ölçütler tanımlı', 'Beş parola değerlendirildi', 'Her zayıf parola gerekçeli', 'Güvenli alternatif önerildi'],
  },
  {
    slug: 'sec-log-inceleme',
    courseSlug: 'siber-guvenlik',
    title: 'Örnek Log Kayıtlarını İnceleme',
    description: 'Sahte bir erişim logunda başarısız giriş denemelerini ve olağan dışı saatleri tespit edin.',
    level: 'intermediate', minutes: 75,
    goals: ['Log satırı ayrıştırmak', 'Anomali işaretlemek', 'Savunma önerisi yazmak'],
    requirements: ['Metin işleme', 'Temel ağ bilgisi'],
    steps: [
      { title: 'Biçimi çöz', description: 'IP, zaman ve durum alanlarını ayırın.' },
      { title: 'Say', description: 'IP başına başarısız denemeyi sayın.' },
      { title: 'Eşik', description: 'Beşten fazla başarısız denemeyi işaretleyin.' },
      { title: 'Öneri', description: 'Hız sınırlama ve MFA önerisi yazın.' },
    ],
    starterCode: 'loglar = [\n  "10.0.0.5 02:13 FAIL",\n  "10.0.0.5 02:14 FAIL",\n  "10.0.0.7 09:02 OK",\n]\n# TODO: IP bazında başarısız sayımı',
    starterLanguage: 'python',
    hints: ['split() boşluklara göre ayırır.', 'collections.Counter sayımı kolaylaştırır.', 'Gece saatleri tek başına kanıt değildir.'],
    expectedOutput: '10.0.0.5: 2 başarısız (eşik altı) örneği gibi net bir özet.',
    solutionCode: 'from collections import Counter\nloglar = ["10.0.0.5 02:13 FAIL", "10.0.0.5 02:14 FAIL", "10.0.0.7 09:02 OK"]\nsayac = Counter()\nfor satir in loglar:\n    ip, saat, durum = satir.split()\n    if durum == "FAIL":\n        sayac[ip] += 1\nprint(sayac)',
    solutionLanguage: 'python',
    checklist: ['Log alanları ayrıştırıldı', 'IP bazında sayım var', 'Eşik işaretlemesi yapıldı', 'Savunma önerisi yazıldı'],
  },
  {
    slug: 'sec-ag-savunma',
    courseSlug: 'siber-guvenlik',
    title: 'Yerel Ağ Savunma Planı',
    description: 'Küçük bir ofis ağı için segmentasyon, güncelleme ve yedekleme içeren savunma planı hazırlayın.',
    level: 'intermediate', minutes: 90,
    goals: ['Ağ segmentasyonu', 'Yama yönetimi', 'Yedek ve geri dönüş planı'],
    requirements: ['Temel ağ kavramları', 'Risk değerlendirme bakışı'],
    steps: [
      { title: 'Envanter', description: 'Cihaz ve hizmetleri listeleyin.' },
      { title: 'Segment', description: 'Konuk, ofis ve sunucu ağlarını ayırın.' },
      { title: 'Sertleştir', description: 'Güncelleme, MFA ve en az yetki kurallarını yazın.' },
      { title: 'Test', description: 'Yedekten geri dönüşü aylık test planına bağlayın.' },
    ],
    starterCode: '# Savunma planı şablonu\n- Envanter:\n- Segmentler:\n- Sertleştirme:\n- Yedek/geri dönüş:',
    starterLanguage: 'markdown',
    hints: ['Konuk ağı sunucuya erişememeli.', 'Yedek testi olmayan yedek güvenilir değildir.', 'En az yetki ilkesini her hesap için yazın.'],
    expectedOutput: 'Dört bölümlü, ölçülebilir maddeler içeren plan.',
    solutionCode: '- Envanter: 12 dizüstü, 1 yazıcı, 1 NAS\n- Segmentler: ofis, konuk, sunucu VLAN\n- Sertleştirme: aylık yama, MFA, yönetici hesapları ayrı\n- Yedek: gecelik NAS, aylık çevrimdışı kopya ve geri dönüş testi',
    solutionLanguage: 'markdown',
    checklist: ['Envanter tamam', 'Segmentler tanımlı', 'Sertleştirme maddeleri var', 'Yedek testi planlandı'],
  },
  {
    slug: 'ai-prompt-tasarimi',
    courseSlug: 'yapay-zeka-temelleri',
    title: 'Etkili Prompt Tasarımı',
    description: 'Belirsiz bir isteği bağlam, rol, kısıt ve çıktı biçimi içeren net bir prompta dönüştürün.',
    level: 'beginner', minutes: 45,
    goals: ['Prompt bileşenleri', 'Kısıt yazmak', 'Çıktı formatı belirtmek'],
    requirements: ['Herhangi bir sohbet tabanlı asistana erişim'],
    steps: [
      { title: 'Bağlam', description: 'Kim için, hangi amaçla yazıldığını belirtin.' },
      { title: 'Rol', description: 'Asistana uzman rolü verin.' },
      { title: 'Kısıt', description: 'Uzunluk, dil ve kaçınılacak içerikleri yazın.' },
      { title: 'Biçim', description: 'Çıktıyı madde listesi veya tablo olarak isteyin.' },
    ],
    starterCode: 'Kötü prompt: "Bana Python öğret."\n# TODO: bağlam + rol + kısıt + biçim ile yeniden yaz',
    starterLanguage: 'markdown',
    hints: ['"Üniversite birinci sınıf öğrencisi" gibi somut hedef kitle belirtin.', 'Kaç örnek istediğinizi sayıyla yazın.', 'Belirsiz sıfatlar yerine ölçüt verin.'],
    expectedOutput: 'Dört bileşeni içeren tek paragraflık prompt.',
    solutionCode: 'Sen deneyimli bir Python eğitmenisin. Üniversite birinci sınıf öğrencisine döngüleri anlatacaksın. 200 kelimeyi geçme, günlük hayattan bir örnek kullan ve sonunda 3 maddelik özet ver. Kod bloğu kullan.',
    solutionLanguage: 'markdown',
    checklist: ['Bağlam var', 'Rol tanımlı', 'Kısıtlar ölçülebilir', 'Çıktı biçimi belirtildi'],
  },
  {
    slug: 'ai-cikti-degerlendirme',
    courseSlug: 'yapay-zeka-temelleri',
    title: 'Yapay Zekâ Çıktısını Değerlendirme',
    description: 'Bir modelin ürettiği metni doğruluk, kaynak ve tutarlılık açısından puanlayın.',
    level: 'intermediate', minutes: 60,
    goals: ['Doğrulama alışkanlığı', 'Kaynak kontrolü', 'Puanlama ölçütü'],
    requirements: ['Bir model çıktısı', 'Güvenilir kaynak erişimi'],
    steps: [
      { title: 'Ölçüt seç', description: 'Doğruluk, dayanak ve dil tutarlılığı başlıklarını belirleyin.' },
      { title: 'İncele', description: 'Her iddiayı resmî kaynakla karşılaştırın.' },
      { title: 'Puanla', description: '1-5 arası puan ve gerekçe yazın.' },
      { title: 'Düzelt', description: 'Yanlış iddiaları düzeltilmiş haliyle yeniden yazın.' },
    ],
    starterCode: 'Çıktı: "Python 2000 yılında yayınlandı."\n# TODO: iddiayı kaynakla doğrula ve puanla',
    starterLanguage: 'markdown',
    hints: ['Python 1991’de yayımlandı; resmî tarihçe python.org’da.', 'Puanı gerekçesiz vermeyin.', 'Düzeltme cümlesi kısa ve net olsun.'],
    expectedOutput: 'Doğruluk 1/5 + gerekçe + düzeltilmiş cümle.',
    solutionCode: 'Doğruluk: 1/5 — Python ilk kez 1991’de yayımlandı (python.org tarihçe).\nDüzeltme: "Python ilk kez 1991 yılında yayımlandı."',
    solutionLanguage: 'markdown',
    checklist: ['Ölçütler tanımlı', 'Kaynak kontrolü yapıldı', 'Puan gerekçeli', 'Düzeltilmiş cümle yazıldı'],
  },
  {
    slug: 'ai-kullanim-senaryosu',
    courseSlug: 'yapay-zeka-temelleri',
    title: 'Yapay Zekâ Kullanım Senaryosu',
    description: 'Ders çalışma sürecinizde yapay zekâyı etik ve verimli kullanacağınız bir senaryo tasarlayın.',
    level: 'beginner', minutes: 60,
    goals: ['Kullanım sınırı belirlemek', 'Mahremiyet kuralları', 'Doğrulama adımı eklemek'],
    requirements: ['Kendi çalışma rutininiz'],
    steps: [
      { title: 'Görev seç', description: 'Özet çıkarma gibi tek bir kullanım seçin.' },
      { title: 'Sınır koy', description: 'Neyi yapmayacağınızı (ör. ödev metnini aynen kopyalamamak) yazın.' },
      { title: 'Mahremiyet', description: 'Kişisel veri paylaşmama kuralı ekleyin.' },
      { title: 'Doğrula', description: 'Çıktıyı ders kaynağıyla karşılaştırma adımı ekleyin.' },
    ],
    starterCode: '# Senaryo şablonu\nAmaç:\nYapmadıklarım:\nMahremiyet:\nDoğrulama:',
    starterLanguage: 'markdown',
    hints: ['Tek kullanım alanı seçmek senaryoyu netleştirir.', 'Doğrulama adımı olmadan senaryo eksik kalır.', 'Kişisel veri örnekleri vermeyin.'],
    expectedOutput: 'Dört başlıklı, uygulanabilir kısa senaryo.',
    solutionCode: 'Amaç: Ders notlarımı kendi cümlelerimle özetlemek.\nYapmadıklarım: Ödev metnini aynen kullanmam, sınavda kullanmam.\nMahremiyet: Ad, numara ve özel bilgi paylaşmam.\nDoğrulama: Özeti ders kitabıyla karşılaştırır, hataları düzeltirim.',
    solutionLanguage: 'markdown',
    checklist: ['Tek amaç tanımlı', 'Yapılmayacaklar listelendi', 'Mahremiyet kuralı var', 'Doğrulama adımı var'],
  },
];

async function seedMiniProjects(tx: SqliteExecutor, seededAt: string): Promise<void> {
  for (const project of SEED_MINI_PROJECTS) {
    await tx.run(
      `INSERT OR IGNORE INTO local_mini_projects
        (id, course_id, slug, title, description, level, estimated_minutes, goals_json, requirements_json,
         steps_json, starter_code, starter_language, hints_json, expected_output, solution_code, solution_language,
         checklist_json, published, position, revision, created_at, updated_at)
       SELECT ?, c.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1,
              COALESCE((SELECT MAX(position) FROM local_mini_projects WHERE course_id = c.id), 0) + 1, 1, ?, ?
       FROM local_courses c WHERE c.slug = ?`,
      [
        `project-${project.slug}`, project.slug, project.title, project.description, project.level, project.minutes,
        JSON.stringify(project.goals), JSON.stringify(project.requirements), JSON.stringify(project.steps),
        project.starterCode, project.starterLanguage, JSON.stringify(project.hints), project.expectedOutput,
        project.solutionCode, project.solutionLanguage, JSON.stringify(project.checklist), seededAt, seededAt,
        project.courseSlug,
      ],
    );
  }
}

export async function seedAuthorityContent(tx: SqliteExecutor): Promise<AuthoritySeedCounts> {
  const manifests = loadValidatedAuthorityManifests();
  const seededAt = new Date().toISOString();
  for (const manifest of manifests) await insertManifest(tx, manifest, seededAt);
  await seedLearningPaths(tx, seededAt);
  await seedMiniProjects(tx, seededAt);
  const [categories, courses, modules, lessons, quizzes, questions] = await Promise.all([
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_categories'),
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_courses'),
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_modules'),
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_lessons'),
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_quizzes'),
    tx.get<{ count: number }>('SELECT COUNT(*) AS count FROM local_questions'),
  ]);
  return {
    categories: categories?.count ?? 0,
    courses: courses?.count ?? 0,
    modules: modules?.count ?? 0,
    lessons: lessons?.count ?? 0,
    quizzes: quizzes?.count ?? 0,
    questions: questions?.count ?? 0,
  };
}
