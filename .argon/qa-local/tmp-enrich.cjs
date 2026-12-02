/* One-shot additive content enrichment: appends deep-dive blocks after existing lesson blocks. */
const fs = require('fs');
const path = require('path');

const COURSES = ['python-temelleri', 'web-gelistirme', 'sql-veritabani', 'siber-guvenlik', 'yapay-zeka-temelleri'];
const COURSES_DIR = path.join(__dirname, '..', '..', 'content', 'courses');

const heading = (text) => ({ type: 'heading', payload: { level: 2, text } });
const term = (t, d) => ({ type: 'term', payload: { term: t, definition: d } });
const table = (headers, rows, caption) => ({ type: 'table', payload: { headers, rows, caption } });
const check = (question, options, explanation) => ({ type: 'knowledge_check', payload: { question, options, explanation } });
const predict = (code, language, expectedOutput, explanation) => ({ type: 'predict', payload: { code, language, expectedOutput, explanation } });
const warning = (title, text) => ({ type: 'warning', payload: { title, text } });
const expandable = (title, text) => ({ type: 'expandable', payload: { title, text } });
const summary = (points) => ({ type: 'summary', payload: { points } });
const refs = (items) => ({ type: 'references', payload: { items } });
const comparison = (leftTitle, rightTitle, rows) => ({ type: 'comparison', payload: { leftTitle, rightTitle, rows } });

const ENRICHMENT = {
  /* ============================ PYTHON ============================ */
  'lesson-beun-python-m1-l1': [
    heading('Pekiştirme: Yorumlayıcıyı ve Hata Okumayı Pekiştir'),
    term('Yorumlayıcı (Interpreter)', 'Kaynak kodu satır satır (veya bytecode üzerinden) çalıştıran ve programı ayrı bir derleme adımı olmadan yürüten program. CPython, Python’un resmî ve en yaygın yorumlayıcısıdır.'),
    term('Bytecode', 'Kaynak kodun taşınabilir ara temsili. CPython önce .py dosyasını bytecode’a çevirir, sonra Python Sanal Makinesi bu bytecode’u yürütür.'),
    table(
      ['Kavram', 'Ne işe yarar', 'Örnek'],
      [
        ['REPL', 'Tek tek ifadeleri anında denemek', 'python3 yazıp >>> isteminde çalışmak'],
        ['Betik dosyası', 'Çok satırlı programı saklamak', 'python merhaba.py'],
        ['Traceback', 'Hatanın satırını ve türünü göstermek', 'ValueError: invalid literal'],
      ],
      'Çalışma biçimleri ve hata çıktısı karşılaştırması',
    ),
    check(
      'CPython bir .py dosyasını çalıştırırken hangi sıra izlenir?',
      [
        { label: 'Önce bytecode üretilir, sonra sanal makine yürütür', correct: true },
        { label: 'Kod doğrudan makine diline derlenip işlemciye gönderilir', correct: false },
        { label: 'Tarayıcı JavaScript motorunda çalıştırılır', correct: false },
      ],
      'CPython kaynak kodu önce bytecode’a çevirir; Python Sanal Makinesi bu ara kodu yürütür.',
    ),
    predict(
      'print(2 ** 3, 10 // 3, 10 % 3)',
      'python',
      '8 3 1',
      '** üs alır (2³=8), // tam sayı bölmesidir (10//3=3), % ise kalanı verir (10%3=1).',
    ),
    warning(
      'Girintide sekme ve boşluk karıştırmak',
      'Aynı blokta sekme ile 4 boşluğu karıştırmak IndentationError veya TabError üretir. Editörünüzü yalnızca boşluk kullanacak şekilde ayarlayın; PEP 8 her girinti düzeyinde 4 boşluk önerir.',
    ),
    expandable(
      'Sanal ortam neden gerekli?',
      'Projeler farklı sürümlerdeki paketlere ihtiyaç duyabilir. python3 -m venv .venv ile proje başına izole bir ortam oluşturup kaynak .venv/bin/activate (Windows’ta .venv\\Scripts\\activate) ile etkinleştirirsiniz. Böylece sistemdeki Python kurulumunu bozmadan bağımlılıkları yönetirsiniz.',
    ),
    summary([
      'Python kaynak kodu yorumlayıcı tarafından bytecode’a çevrilerek çalıştırılır.',
      'print() ve f-string ile okunaklı çıktı üretilir.',
      'Girinti sözdiziminin parçasıdır; tutarlı 4 boşluk kullanılır.',
      'Traceback, hatanın yerini ve türünü gösteren en önemli ipucudur.',
    ]),
    refs([
      { title: 'Python Resmî Eğitimi — Yorumlayıcı', url: 'https://docs.python.org/3/tutorial/interpreter.html' },
      { title: 'PEP 8 — Stil Rehberi', url: 'https://peps.python.org/pep-0008/' },
    ]),
  ],

  'lesson-beun-python-m1-l2': [
    heading('Pekiştirme: Girdi, Tip Dönüşümü ve Hata Yönetimi'),
    term('stdout / stderr', 'Standart çıktı ve standart hata akışları. print() stdout’a yazar; hata iletileri stderr’e gider, bu yüzden ikisi ayrı yönlendirilebilir.'),
    term('ValueError', 'Doğru tipte ama geçersiz değer verildiğinde oluşan hata. int("7.5") veya float("abc") ValueError fırlatır.'),
    table(
      ['İfade', 'Dönen değer', 'Dikkat'],
      [
        ['input("Ad: ")', 'Her zaman str', 'Sayı için int()/float() ile dönüştürün'],
        ['int("42")', '42', 'Yalnızca tam sayı metni kabul eder'],
        ['float("3.14")', '3.14', 'Ondalık ayırıcı nokta olmalı'],
      ],
      'Girdi ve tip dönüşümü davranışları',
    ),
    check(
      'input() fonksiyonu kullanıcıdan aldığı değeri hangi tipte döndürür?',
      [
        { label: 'Her zaman str', correct: true },
        { label: 'Girilen değere göre otomatik int veya float', correct: false },
        { label: 'Her zaman float', correct: false },
      ],
      'input() daima metin (str) döndürür; sayısal işlem için açıkça dönüştürmek gerekir.',
    ),
    predict(
      'yas = input("Yaş: ")\nprint(yas + 1)',
      'python',
      'TypeError: can only concatenate str (not "int") to str',
      'input() str döndürür; str + int işlemi TypeError üretir. Doğrusu int(yas) + 1 olur.',
    ),
    warning(
      'Dönüşümü try/except olmadan yapmak',
      'Kullanıcı sayı yerine harf girerse float() ValueError fırlatır ve program çöker. Üretimde try/except ValueError ile anlaşılır mesaj verin ve yeniden sorun.',
    ),
    expandable(
      'Güvenli sayı okuma kalıbı',
      'while True: try: deger = float(input("Sayı: ")); break; except ValueError: print("Geçerli bir sayı girin.") Bu döngü, geçerli girdi gelene kadar kullanıcıyı yönlendirir.',
    ),
    summary([
      'input() her zaman metin döndürür; sayısal işlem için dönüştürün.',
      'Geçersiz dönüşüm ValueError üretir; yakalanmazsa program durur.',
      'try/except ile kullanıcı dostu hata mesajı verin.',
      'stdout ve stderr farklı akışlardır; hata ayıklamada ayrı okunur.',
    ]),
    refs([
      { title: 'Python — Yerleşik Fonksiyonlar (input, int, float)', url: 'https://docs.python.org/3/library/functions.html' },
      { title: 'Python — Hatalar ve İstisnalar', url: 'https://docs.python.org/3/tutorial/errors.html' },
    ]),
  ],

  'lesson-beun-python-m2-l1': [
    heading('Pekiştirme: Tipler ve Karar Mantığı'),
    term('Dinamik tipleme', 'Değişkenin tipinin önceden bildirilmediği; değere göre çalışma zamanında belirlendiği model. type(x) ile anlık tipi görebilirsiniz.'),
    term('Truthiness', 'Koşullarda değerin doğru/yanlış sayılması. 0, 0.0, "", [], {} ve None yanlış; diğer çoğu değer doğrudur.'),
    table(
      ['Tip', 'Örnek', 'Not'],
      [
        ['int', '42', 'Tam sayı; sınırsız büyüklük'],
        ['float', '3.14', 'Ondalık; ikili kesirlilik hatası olabilir'],
        ['str', '"Beün"', 'Değiştirilemez metin dizisi'],
        ['bool', 'True / False', 'int’in alt sınıfıdır'],
      ],
      'Python’un temel veri tipleri',
    ),
    check(
      '0.1 + 0.2 == 0.3 ifadesi Python’da neden False döner?',
      [
        { label: 'Kayan noktalı sayılar ikili sistemde tam temsil edilemez', correct: true },
        { label: 'Python ondalık toplamayı desteklemez', correct: false },
        { label: '== operatörü yalnızca tam sayılarda çalışır', correct: false },
      ],
      '0.1 ve 0.2 ikili sistemde tam temsil edilemediği için toplam 0.30000000000000004 çıkar. Para gibi hassas değerlerde Decimal kullanılır.',
    ),
    predict(
      'puan = 72\nif puan >= 85:\n    harf = "AA"\nelif puan >= 70:\n    harf = "BB"\nelse:\n    harf = "FF"\nprint(harf)',
      'python',
      'BB',
      '72, 85 eşiğini geçmez ama 70 eşiğini geçer; elif dalı çalışır ve BB yazdırılır.',
    ),
    warning(
      'Atama (=) ile karşılaştırmayı (==) karıştırmak',
      'if x = 5 yazmak SyntaxError üretir; karşılaştırma için if x == 5 kullanılmalıdır. Ayrıca "5" + 5 gibi farklı tipleri toplamak TypeError üretir; açıkça dönüştürün.',
    ),
    expandable(
      'Koşul zincirlerinde erken çıkış',
      'Derin iç içe if’ler yerine erken return veya elif zinciri kullanmak okunabilirliği artırır. Her koşulun tek bir sorumluluğu olmalı; aksi halde test etmek zorlaşır.',
    ),
    summary([
      'int, float, str ve bool temel tiplerdir; dinamik tipleme çalışma zamanında uygulanır.',
      'Kayan noktalı karşılaştırmalarda epsilon veya Decimal tercih edin.',
      'if/elif/else ilk doğru dalda durur; sıralama önemlidir.',
      '= atama, == karşılaştırmadır.',
    ]),
    refs([
      { title: 'Python — Yerleşik Tipler', url: 'https://docs.python.org/3/library/stdtypes.html' },
      { title: 'Python — Decimal Modülü', url: 'https://docs.python.org/3/library/decimal.html' },
    ]),
  ],

  'lesson-beun-python-m2-l2': [
    heading('Pekiştirme: Döngü Seçimi ve Sınırlar'),
    term('İterasyon', 'Bir işlemin koleksiyon veya aralık üzerinde tekrar tekrar yürütülmesi. for, üzerinde gezilebilir (iterable) nesneleri dolaşır.'),
    term('Sonsuz döngü', 'Koşulu hiç yanlış olmayan while döngüsü. break ile çıkılmazsa program takılır.'),
    table(
      ['Döngü', 'Ne zaman kullanılır', 'Tipik kalıp'],
      [
        ['for', 'Bilinen koleksiyon/aralık', 'for i in range(n):'],
        ['while', 'Koşula bağlı tekrar', 'while devam: ...'],
        ['break/continue', 'Erken çıkış / adım atlama', 'if kosul: break'],
      ],
      'for ve while seçim rehberi',
    ),
    check(
      'range(3) hangi sayıları üretir?',
      [
        { label: '0, 1, 2', correct: true },
        { label: '1, 2, 3', correct: false },
        { label: '0, 1, 2, 3', correct: false },
      ],
      'range başlangıç 0, bitiş hariç çalışır; bu yüzden range(3) 0,1,2 üretir.',
    ),
    predict(
      'toplam = 0\nfor sayi in range(1, 5):\n    toplam += sayi\nprint(toplam)',
      'python',
      '10',
      '1+2+3+4 = 10. range(1,5) 5’i içermez.',
    ),
    warning(
      'Döngü içinde listeyi değiştirmek',
      'for döngüsüyle gezdiğiniz listeye eleman ekleyip silmek, elemanların atlanmasına yol açar. Bunun yerine yeni bir liste oluşturun veya kopya üzerinde gezinin.',
    ),
    expandable(
      'enumerate ve zip ile okunabilir döngüler',
      'for i, ad in enumerate(isimler): indeks ve değeri birlikte verir. for ad, not_ in zip(isimler, notlar): iki koleksiyonu paralel dolaşır. Manuel sayaç tutmayı azaltır.',
    ),
    summary([
      'for bilinen koleksiyonlar, while koşula bağlı tekrarlar için uygundur.',
      'range(başlangıç, bitiş, adım) bitişi içermez.',
      'break ve continue akışı kontrol eder.',
      'Gezinirken koleksiyonu değiştirmekten kaçının.',
    ]),
    refs([
      { title: 'Python — for Deyimi', url: 'https://docs.python.org/3/tutorial/controlflow.html#for-statements' },
      { title: 'Python — range Fonksiyonu', url: 'https://docs.python.org/3/library/stdtypes.html#range' },
    ]),
  ],

  'lesson-beun-python-m3-l1': [
    heading('Pekiştirme: Fonksiyon Sözleşmesi ve Koleksiyonlar'),
    term('Parametre / argüman', 'Fonksiyon tanımındaki değişken parametre, çağrı sırasında gönderilen değer argümandır.'),
    term('Saf fonksiyon', 'Aynı girdiye her zaman aynı çıktıyı veren ve dış durumu değiştirmeyen fonksiyon. Test edilmesi ve akıl yürütülmesi kolaydır.'),
    table(
      ['Koleksiyon', 'Özellik', 'Tipik kullanım'],
      [
        ['list', 'Sıralı, değiştirilebilir', 'Sıra önemli kayıtlar'],
        ['dict', 'Anahtar-değer, hızlı arama', 'Ad→not eşlemesi'],
        ['tuple', 'Sıralı, değiştirilemez', 'Sabit kayıtlar, döndürülen çoklu değer'],
      ],
      'Liste, sözlük ve tuple seçimi',
    ),
    check(
      'Bir fonksiyonun “saf” (pure) sayılması için hangisi doğrudur?',
      [
        { label: 'Aynı girdi için aynı çıktıyı verir ve dış durumu değiştirmez', correct: true },
        { label: 'Mutlaka print() ile çıktı yazar', correct: false },
        { label: 'Global değişken kullanır', correct: false },
      ],
      'Saf fonksiyon yan etkisizdir; aynı girdi aynı çıktıyı üretir.',
    ),
    predict(
      'notlar = {}\nnotlar["Ada"] = 90\nprint(notlar.get("Ada"), notlar.get("Ece", 0))',
      'python',
      '90 0',
      'get() var olan anahtarın değerini, yoksa verilen varsayılanı (0) döndürür; KeyError oluşmaz.',
    ),
    warning(
      'Değiştirilebilir varsayılan argüman',
      'def ekle(x, liste=[]) tanımındaki liste tüm çağrılar arasında paylaşılır. Bunun yerine liste=None alıp içeride liste = liste or [] oluşturun.',
    ),
    expandable(
      'Tip ipuçları (type hints)',
      'def ortalama(notlar: list[float]) -> float: imzası, okuyucuya ve editöre girdi ve çıktı tiplerini açıklar. Python çalışma zamanında zorlamaz; static kontrol araçları (mypy, pyright) hataları erken yakalar.',
    ),
    summary([
      'Fonksiyonlar parametre alır, return ile değer döndürür.',
      'Saf fonksiyonlar test edilebilir ve öngörülebilirdir.',
      'dict anahtar-değer eşlemesinde hızlı arama sağlar.',
      'Değiştirilebilir varsayılan argümanlardan kaçının.',
    ]),
    refs([
      { title: 'Python — Fonksiyon Tanımlama', url: 'https://docs.python.org/3/tutorial/controlflow.html#defining-functions' },
      { title: 'Python — Veri Yapıları', url: 'https://docs.python.org/3/tutorial/datastructures.html' },
    ]),
  ],

  'lesson-beun-python-m3-l2': [
    heading('Pekiştirme: Para ve Not Hesaplarında Doğruluk'),
    term('Modülerlik', 'Bir programı tek sorumluluklu küçük fonksiyonlara ayırma. Hesaplama, biçimlendirme ve girdi okuma ayrı fonksiyonlara taşınır.'),
    term('Yuvarlama hatası', 'Kayan noktalı sayılarla para hesaplarında biriken küçük sapma. round() veya Decimal ile kontrol altına alınır.'),
    table(
      ['Parça', 'Sorumluluk', 'Örnek fonksiyon'],
      [
        ['Girdi', 'Ham veriyi okuma ve doğrulama', 'oku_harcama()'],
        ['Hesaplama', 'Toplam ve ortalama üretme', 'toplam(harcamalar)'],
        ['Çıktı', 'Biçimlendirme ve yazdırma', 'raporla(sonuc)'],
      ],
      'Hesaplayıcıyı üç sorumluluğa ayırma',
    ),
    check(
      'Para toplamını iki ondalıkla güvenilir göstermek için hangisi en uygundur?',
      [
        { label: 'Decimal ile hesaplayıp yalnızca gösterirken biçimlendirmek', correct: true },
        { label: 'Her adımda int() ile kesmek', correct: false },
        { label: 'float toplamı hiç yuvarlamadan yazdırmak', correct: false },
      ],
      'Decimal ondalık hatayı önler; biçimlendirme yalnızca sunumda yapılır.',
    ),
    predict(
      'from decimal import Decimal\nprint(Decimal("0.1") + Decimal("0.2"))',
      'python',
      '0.3',
      'Decimal ondalık değerleri tam temsil eder; float’taki 0.30000000000000004 sorunu oluşmaz.',
    ),
    warning(
      'Hesaplama ile biçimlendirmeyi karıştırmak',
      'Ara toplamlarda yuvarlamak, sonucu saptırabilir. Hesaplamayı tam hassasiyetle yapın; yalnızca nihai çıktıda f"{tutar:.2f}" ile biçimlendirin.',
    ),
    expandable(
      'dataclass ile temiz kayıt modeli',
      'from dataclasses import dataclass ile @dataclass class Harcama: ad: str; tutar: Decimal tanımlamak, sözlükle yönetilen dağınık kayıtları tip güvenli ve okunaklı nesnelere dönüştürür.',
    ),
    summary([
      'Hesaplama, girdi ve sunum sorumluluklarını ayırın.',
      'Para için Decimal veya kontrollü yuvarlama kullanın.',
      'dict.get varsayılan değerle eksik anahtarları güvenle işler.',
      'Modüler fonksiyonlar test edilebilir ve yeniden kullanılabilir.',
    ]),
    refs([
      { title: 'Python — Decimal Modülü', url: 'https://docs.python.org/3/library/decimal.html' },
      { title: 'Python — dataclasses', url: 'https://docs.python.org/3/library/dataclasses.html' },
    ]),
  ],

  /* ============================== WEB ============================== */
  'lesson-beun-web-m1-l1': [
    heading('Pekiştirme: Semantik Yapıyı Doğrulama'),
    term('Landmark (işaret bölgesi)', 'header, nav, main, aside, footer gibi, ekran okuyucuların sayfada hızla atlamasına yarayan anlamsal bölgeler.'),
    term('Belge dışanahattı (outline)', 'h1–h6 başlık sırasının oluşturduğu yapı. Atlanan başlık düzeyleri gezinmeyi zorlaştırır.'),
    table(
      ['Etiket', 'Anlamı', 'Ne zaman'],
      [
        ['main', 'Sayfanın ana içeriği', 'Sayfada bir kez'],
        ['section', 'Temalı bölüm', 'Başlığı olan gruplar'],
        ['article', 'Bağımsız içerik', 'Haber, kart, yorum'],
        ['nav', 'Gezinme bağlantıları', 'Menüler, içindekiler'],
      ],
      'Semantik etiketlerin görevleri',
    ),
    check(
      'Bir sayfadaki ana içerik hangi etiketle işaretlenmelidir?',
      [
        { label: 'main', correct: true },
        { label: 'div class="content"', correct: false },
        { label: 'section her zaman', correct: false },
      ],
      'main, ana içeriği işaretler ve sayfada genellikle bir kez kullanılır.',
    ),
    warning(
      'Başlık seviyelerini atlamak ve div yığını kullanmak',
      'Görsel boyut için h4 kullanıp h2 atlamak belge dışanahattını bozar. Her bölüm mantıksal olarak bir alt seviye başlıkla başlamalı; süsleme için CSS kullanılmalı.',
    ),
    expandable(
      'ARIA rolüne gerek var mı?',
      'Yerel semantik etiketler (nav, main, button) zaten doğru rolü taşır. role="navigation" gibi gereksiz ARIA eklemek gürültü yaratır; ARIA yalnızca yerel etiketin anlamı yetmediğinde kullanılır.',
    ),
    summary([
      'Semantik etiketler içeriğin anlamını ve gezinme yapısını taşır.',
      'Ana içerik main ile, bağımsız içerik article ile işaretlenir.',
      'Başlık hiyerarşisi atlanmadan ilerlemelidir.',
      'Gereksiz ARIA yerine doğru yerel etiketi seçin.',
    ]),
    refs([
      { title: 'MDN — HTML Bölümleme ve Başlıklar', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/main' },
      { title: 'HTML Standard — Sections', url: 'https://html.spec.whatwg.org/multipage/sections.html' },
    ]),
  ],

  'lesson-beun-web-m1-l2': [
    heading('Pekiştirme: Erişilebilir Görsel ve Form Kalıpları'),
    term('alt metni', 'Görselin anlamını metne çeviren alternatif açıklama. Ekran okuyucular ve görsel yüklenemediğinde devreye girer.'),
    term('label ilişkilendirmesi', 'label for="id" ile input id eşleşmesi; tıklama ve ekran okuyucu okumasını doğru hedefe bağlar.'),
    table(
      ['Görsel türü', 'alt metni', 'Örnek'],
      [
        ['Bilgi taşıyan', 'İçeriği anlatan kısa metin', 'alt="Kurum binasının giriş kapısı"'],
        ['Süsleme', 'Boş bırakılır', 'alt=""'],
        ['Buton/ikon', 'Eylemi anlatır', 'alt="Aramayı başlat"'],
      ],
      'Görsel türüne göre alt metni',
    ),
    check(
      'Yalnızca süsleme amaçlı bir görsel için alt metni nasıl olmalıdır?',
      [
        { label: 'alt="" olarak boş bırakılmalı', correct: true },
        { label: 'alt="resim" yazılmalı', correct: false },
        { label: 'Dosya adı yazılmalı', correct: false },
      ],
      'Süsleme görselleri ekran okuyucudan saklamak için boş alt metni kullanılır.',
    ),
    warning(
      '“Buraya tıkla” bağlantı metni',
      'Bağlantı metni tek başına anlamlı olmalı. “İletişim formunu aç” gibi açıklayıcı metin kullanın; “buraya tıkla” ekran okuyucuda bağlamdan kopar.',
    ),
    expandable(
      'aria-describedby ile ek açıklama',
      'Hata mesajını input ile aria-describedby="hata-eposta" üzerinden bağlamak, ekran okuyucunun alan odaklandığında hatayı okumasını sağlar. Görsel ipucu tek başına yeterli değildir.',
    ),
    summary([
      'Her görselin rolüne uygun alt metni olmalı; süsleme için alt="" kullanılır.',
      'Form alanları label ile ilişkilendirilmelidir.',
      'Bağlantı metni tek başına anlamlı olmalıdır.',
      'Hata mesajları aria-describedby ile alana bağlanır.',
    ]),
    refs([
      { title: 'MDN — img ve alt', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/img' },
      { title: 'MDN — label', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/label' },
    ]),
  ],

  'lesson-beun-web-m2-l1': [
    heading('Pekiştirme: Box Model ve Akışkan Yerleşim'),
    term('box-sizing: border-box', 'Genişlik ve yüksekliğe padding ve border’ı dahil eder; boyut hesaplarını öngörülebilir kılar.'),
    term('Flex konteyner', 'display:flex verilen öğe; alt öğeleri tek eksende hizalar ve boşlukları paylaştırır.'),
    table(
      ['Özellik', 'Etkisi', 'Not'],
      [
        ['box-sizing: border-box', 'padding border içeride', 'Genelde önerilen varsayılan'],
        ['gap', 'Alt öğeler arası boşluk', 'margin hilesinden temiz'],
        ['flex-wrap: wrap', 'Sığmayanları alta alır', 'Kart ızgaralarında kullanışlı'],
      ],
      'Flexbox’ta sık kullanılan ayarlar',
    ),
    check(
      'box-sizing: border-box etkinleştirildiğinde width: 300px nasıl yorumlanır?',
      [
        { label: 'Padding ve border genişliğe dahil edilir', correct: true },
        { label: 'Padding ve border genişliğe eklenir', correct: false },
        { label: 'Width yok sayılır', correct: false },
      ],
      'border-box, content + padding + border toplamını verilen genişliğe sığdırır.',
    ),
    warning(
      'min-width: 100% ile padding birleşimi',
      'min-width:100% ve yatay padding birlikte kullanıldığında öğe kapsayıcıdan taşar. box-sizing: border-box veya width:100% + padding yerine iç boşluğu kapsayıcıya taşıyın.',
    ),
    expandable(
      'Mobile-first kırılım yaklaşımı',
      'Önce tek kolon düzen yazın, sonra @media (min-width: 640px) ile çok kolona geçin. Bu yaklaşım küçük ekranda gereksiz ezme kurallarını azaltır ve içerik öncelikli düşünmeyi zorunlu kılar.',
    ),
    summary([
      'box-sizing: border-box boyut hesaplarını basitleştirir.',
      'Flexbox tek eksende hizalama ve boşluk dağıtımı sağlar.',
      'gap, margin hilelerine temiz bir alternatiftir.',
      'Mobile-first yazıp min-width sorgularıyla büyütün.',
    ]),
    refs([
      { title: 'MDN — CSS Box Model', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_box_model' },
      { title: 'MDN — Flexbox Temelleri', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout/Basic_concepts_of_flexbox' },
    ]),
  ],

  'lesson-beun-web-m2-l2': [
    heading('Pekiştirme: Kontrast ve Klavye Erişimi'),
    term('WCAG AA', 'Erişilebilirlik yönergelerinin orta düzeyi; normal metin için 4.5:1, büyük metin için 3:1 kontrast ister.'),
    term(':focus-visible', 'Klavye ile odaklanma durumunu fare tıklamasından ayıran sözde sınıf; odak halkasını yalnızca gerektiğinde gösterir.'),
    table(
      ['İçerik', 'AA kontrast', 'Not'],
      [
        ['Normal metin', '4.5:1', '14pt altı'],
        ['Büyük metin', '3:1', '18pt veya 14pt kalın'],
        ['Arayüz bileşeni', '3:1', 'Kenarlık, ikon'],
      ],
      'WCAG AA kontrast eşikleri',
    ),
    check(
      'WCAG AA’ya göre normal gövde metni için gereken en düşük kontrast oranı nedir?',
      [
        { label: '4.5:1', correct: true },
        { label: '2:1', correct: false },
        { label: '7:1', correct: false },
      ],
      'Normal metin için 4.5:1, büyük metin için 3:1 gerekir.',
    ),
    warning(
      'outline: none ile odak halkasını tamamen kaldırmak',
      'Klavye kullanıcısı hangi öğede olduğunu kaybeder. :focus-visible ile görünür ama estetik bir halka bırakın; hiç kaldırmayın.',
    ),
    expandable(
      'prefers-reduced-motion desteği',
      '@media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms !important; transition-duration: .01ms !important; } } hareket hassasiyeti olan kullanıcılar için animasyonları sadeleştirir.',
    ),
    summary([
      'AA normal metin için 4.5:1, büyük metin için 3:1 ister.',
      'Odak halkasını kaldırmak yerine :focus-visible ile şekillendirin.',
      'prefers-reduced-motion hareket hassasiyetini destekler.',
      'Kontrastı tasarım aşamasında ölçün, sonradan düzeltmeyin.',
    ]),
    refs([
      { title: 'W3C — WCAG Minimum Kontrast', url: 'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html' },
      { title: 'MDN — :focus-visible', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-visible' },
    ]),
  ],

  'lesson-beun-web-m3-l1': [
    heading('Pekiştirme: Güvenli DOM Güncelleme'),
    term('DOM', 'Tarayıcının sayfayı temsil ettiği ağaç model. JavaScript bu ağacı okuyup günceller.'),
    term('XSS', 'Kullanıcı girdisinin güvenilmeyen HTML olarak sayfaya enjekte edilmesiyle çalışan siteler arası betik çalıştırma açığı.'),
    table(
      ['Yöntem', 'Davranış', 'Güvenlik'],
      [
        ['textContent', 'Düz metin yazar', 'Güvenli (HTML yorumlanmaz)'],
        ['innerHTML', 'HTML ayrıştırır', 'Girdi güvenilmezse XSS riski'],
        ['createElement + append', 'Düğüm oluşturur', 'Güvenli, açık yapı'],
      ],
      'Metin güncelleme yöntemlerinin karşılaştırması',
    ),
    check(
      'Kullanıcıdan gelen bir metni sayfaya yazarken hangisi XSS riskini önler?',
      [
        { label: 'textContent kullanmak', correct: true },
        { label: 'innerHTML ile doğrudan yazmak', correct: false },
        { label: 'eval() ile çalıştırmak', correct: false },
      ],
      'textContent metni HTML olarak ayrıştırmaz; bu yüzden betik çalışmaz.',
    ),
    predict(
      'const kutu = document.querySelector("#kutu");\nkutu.textContent = "<b>Kalın</b>";\nconsole.log(kutu.textContent);',
      'javascript',
      '<b>Kalın</b>',
      'textContent etiketi yorumlamaz; metin olduğu gibi saklanır.',
    ),
    warning(
      'Kullanıcı girdisini innerHTML’e vermek',
      'Arama kutusu veya yorum alanından gelen değeri innerHTML’e yazmak, <img onerror=...> gibi yüklerle kod çalıştırılmasına yol açar. Metin için textContent, yapı için createElement kullanın.',
    ),
    expandable(
      'Olay delegasyonu',
      'Liste öğelerine tek tek dinleyici eklemek yerine üst kapsayıcıya bir dinleyici ekleyip event.target üzerinden hedefi bulmak, dinamik listelerde performans ve bellek tasarrufu sağlar.',
    ),
    summary([
      'DOM, sayfanın JavaScript tarafından güncellenen ağaç modelidir.',
      'textContent güvenli metin, innerHTML riskli HTML yazımıdır.',
      'addEventListener ile olayları dinleyin; satır içi onclick’ten kaçının.',
      'Olay delegasyonu dinamik listelerde verimlidir.',
    ]),
    refs([
      { title: 'MDN — Node.textContent', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent' },
      { title: 'MDN — addEventListener', url: 'https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener' },
    ]),
  ],

  'lesson-beun-web-m3-l2': [
    heading('Pekiştirme: Katmanları Ayırarak Sayfa Kurmak'),
    term('Aşamalı geliştirme (progressive enhancement)', 'Temel içerik ve işlevin JavaScript olmadan da çalışması; gelişmiş etkileşimin katman olarak eklenmesi.'),
    term('Semantik form', 'label, input ve button’un yerel davranışlarıyla çalışan, JavaScript yalnızca iyileştirme yapan form.'),
    table(
      ['Katman', 'Sorumluluk', 'Araç'],
      [
        ['Yapı', 'İçerik ve anlam', 'HTML'],
        ['Sunum', 'Düzen ve görünüm', 'CSS'],
        ['Davranış', 'Etkileşim ve doğrulama', 'JavaScript'],
      ],
      'HTML, CSS ve JavaScript sorumlulukları',
    ),
    check(
      'Bir formdaki zorunlu alanı JavaScript olmadan da işaretlemenin doğru yolu hangisidir?',
      [
        { label: 'input required özniteliği', correct: true },
        { label: 'Yalnızca kırmızı kenarlık', correct: false },
        { label: 'Gizli bir div içine uyarı yazmak', correct: false },
      ],
      'required yerel HTML doğrulaması sağlar; JavaScript yalnızca deneyimi iyileştirir.',
    ),
    warning(
      'Satır içi onclick ve stil karışımı',
      'HTML içine onclick="..." ve style="..." gömmek bakımı zorlaştırır ve CSP’yi zayıflatır. Davranışı addEventListener ile, görünümü CSS sınıflarıyla ayırın.',
    ),
    expandable(
      'Gerçek dünya kontrol listesi',
      'Klavye ile tüm etkileşimleri deneyin, 320px genişlikte yatay kaydırma olmadığını doğrulayın, görsellerin alt metnini kontrol edin ve formu JavaScript kapalıyken gönderin.',
    ),
    summary([
      'HTML yapı, CSS sunum, JavaScript davranış katmanıdır.',
      'Temel işlev JavaScript olmadan da çalışmalıdır.',
      'Yerel doğrulama (required) ile başlayın.',
      'Satır içi olay ve stil kullanımından kaçının.',
    ]),
    refs([
      { title: 'MDN — Form Doğrulama', url: 'https://developer.mozilla.org/en-US/docs/Learn/Forms/Form_validation' },
      { title: 'MDN — Progressive Enhancement', url: 'https://developer.mozilla.org/en-US/docs/Glossary/Progressive_Enhancement' },
    ]),
  ],

  /* ============================== SQL ============================== */
  'lesson-beun-sql-m1-l1': [
    heading('Pekiştirme: Anahtar ve Kısıt Mantığı'),
    term('Birincil anahtar (PRIMARY KEY)', 'Tablodaki her satırı benzersiz tanımlayan sütun veya sütun grubu; NULL olamaz ve tekrar edemez.'),
    term('Yabancı anahtar (FOREIGN KEY)', 'Bir sütunun başka tablodaki birincil anahtara başvurmasını zorunlu kılan kısıt; ilişkisel bütünlüğü korur.'),
    table(
      ['Kısıt', 'Ne garanti eder', 'Örnek'],
      [
        ['PRIMARY KEY', 'Benzersiz ve NULL olmayan kimlik', 'ogrenci(id)'],
        ['FOREIGN KEY', 'Başvurulan kaydın varlığı', 'ogrenci(bolum_id) → bolum(id)'],
        ['NOT NULL', 'Boş bırakılamaz', 'ogrenci(ad)'],
      ],
      'Temel bütünlük kısıtları',
    ),
    check(
      'Bir FOREIGN KEY kısıtının temel amacı nedir?',
      [
        { label: 'Başvurulan satırın var olmasını ve ilişkinin tutarlı kalmasını sağlamak', correct: true },
        { label: 'Sorguları hızlandırmak için otomatik indeks oluşturmak', correct: false },
        { label: 'Sütundaki değerleri şifrelemek', correct: false },
      ],
      'Yabancı anahtar, ilişkili kaydın varlığını zorunlu kılarak yetim satırları engeller.',
    ),
    predict(
      'CREATE TABLE bolum (id INTEGER PRIMARY KEY, ad TEXT NOT NULL);\nINSERT INTO bolum (ad) VALUES (\'Yazılım\');\nSELECT COUNT(*) FROM bolum;',
      'sql',
      '1',
      'Tek satır eklendi; COUNT(*) 1 döndürür.',
    ),
    warning(
      'Yabancı anahtarı tanımlayıp zorlamamak',
      'Bazı veritabanlarında (ör. SQLite) yabancı anahtar zorlaması bağlantı başına etkinleştirilmelidir: PRAGMA foreign_keys = ON;. Aksi halde geçersiz bolum_id kabul edilir.',
    ),
    expandable(
      'Bileşik ve vekil anahtar',
      'İki sütunun birlikte PRIMARY KEY (ogrenci_id, ders_id) olması bileşik anahtardır; ilişki tablolarında doğaldır. Tek sütunluk yapay kimlik (id) vekil anahtar olarak okunabilirlik ve indeksleme kolaylığı sağlar.',
    ),
    summary([
      'PRIMARY KEY satırı benzersiz ve NULL’suz tanımlar.',
      'FOREIGN KEY ilişkili kaydın varlığını zorunlu kılar.',
      'SQLite’ta foreign_keys pragması açık olmalıdır.',
      'Kısıtlar veriyi giriş anında korur.',
    ]),
    refs([
      { title: 'PostgreSQL — Kısıtlar', url: 'https://www.postgresql.org/docs/current/ddl-constraints.html' },
      { title: 'SQLite — Foreign Key Support', url: 'https://www.sqlite.org/foreignkeys.html' },
    ]),
  ],

  'lesson-beun-sql-m1-l2': [
    heading('Pekiştirme: Okunaklı ve Kararlı Sorgular'),
    term('Projeksiyon', 'SELECT listesinde hangi sütunların döneceğini seçmek. Açık sütun listesi, şema değişimine karşı daha dayanıklıdır.'),
    term('Kararlı sıralama', 'ORDER BY belirtmeden satır sırasına güvenmemek; LIMIT ile birlikte daima ORDER BY kullanmak.'),
    table(
      ['Cümle', 'Görev', 'Çalışma sırası'],
      [
        ['SELECT', 'Sütun seçimi', '3'],
        ['WHERE', 'Satır filtresi', '2'],
        ['ORDER BY', 'Sıralama', '4'],
        ['LIMIT', 'Satır sayısı', '5'],
      ],
      'Sorgu cümlelerinin mantıksal sırası',
    ),
    check(
      'LIMIT 10 kullanırken neden ORDER BY eklemek önerilir?',
      [
        { label: 'Aksi halde hangi 10 satırın döneceği garanti değildir', correct: true },
        { label: 'LIMIT yalnızca ORDER BY ile sözdizimsel olarak geçerlidir', correct: false },
        { label: 'ORDER BY olmadan LIMIT çalışmaz', correct: false },
      ],
      'Sıralama belirtilmezse veritabanı herhangi bir sırayla satır döndürebilir.',
    ),
    predict(
      'SELECT ad FROM ogrenci\nWHERE puan >= 70\nORDER BY puan DESC\nLIMIT 2;',
      'sql',
      'Puanı en yüksek iki öğrencinin adları, yüksekten alta',
      'WHERE 70 ve üzerini seçer, ORDER BY DESC azalan sıralar, LIMIT 2 ilk iki satırı verir.',
    ),
    warning(
      'SELECT * kullanmak',
      'Üretimde SELECT * gereksiz sütunları taşır ve şema değişince uygulamayı bozabilir. İhtiyaç duyduğunuz sütunları açıkça listeleyin.',
    ),
    expandable(
      'NULL değerlerin sıralanması',
      'PostgreSQL varsayılan olarak NULL’ları büyük sayar (DESC’te başa gelir); SQLite farklı davranır. Taşınabilirlik için ORDER BY puan DESC NULLS LAST gibi açık davranış belirtin.',
    ),
    summary([
      'Açık sütun listesi şema değişimine dayanıklıdır.',
      'LIMIT ile birlikte mutlaka ORDER BY kullanın.',
      'WHERE gruplamadan önce, ORDER BY en sona yakın çalışır.',
      'NULL sıralaması veritabanına göre değişebilir.',
    ]),
    refs([
      { title: 'PostgreSQL — SELECT', url: 'https://www.postgresql.org/docs/current/sql-select.html' },
      { title: 'SQLite — SELECT', url: 'https://www.sqlite.org/lang_select.html' },
    ]),
  ],

  'lesson-beun-sql-m2-l1': [
    heading('Pekiştirme: JOIN Türleri ve Tuzaklar'),
    term('Birleştirme anahtarı', 'İki tabloyu ilişkilendiren sütun çifti (ör. ogrenci.bolum_id = bolum.id).'),
    term('Anti-join', 'Bir tabloda olup diğerinde eşleşmesi olmayan satırları bulma; LEFT JOIN + WHERE ... IS NULL kalıbı.'),
    comparison(
      'INNER JOIN',
      'LEFT JOIN',
      [
        { label: 'Eşleşme yoksa', left: 'Satır düşer', right: 'Sol satır korunur, sağ sütunlar NULL' },
        { label: 'Tipik kullanım', left: 'İlişkisi olan kayıtlar', right: 'Tüm ana kayıtlar + varsa ilişki' },
        { label: 'Sayım örneği', left: 'COUNT(o.id)', right: 'COUNT(o.id) NULL’ları saymaz' },
      ],
    ),
    check(
      'LEFT JOIN kullanıldığında eşleşmeyen sol satırlar için sağ tablo sütunlarına ne olur?',
      [
        { label: 'NULL olarak doldurulur ve satır korunur', correct: true },
        { label: 'Satır tamamen silinir', correct: false },
        { label: 'Sağ tablodan rastgele bir satır eklenir', correct: false },
      ],
      'LEFT JOIN sol tabloyu tam tutar; eşleşme yoksa sağ sütunlar NULL olur.',
    ),
    predict(
      'SELECT b.ad, COUNT(o.id) AS n\nFROM bolum b LEFT JOIN ogrenci o ON o.bolum_id = b.id\nGROUP BY b.ad\nORDER BY b.ad;',
      'sql',
      'Her bölüm için ad ve öğrenci sayısı; öğrencisi olmayan bölüm 0 gösterir',
      'COUNT(o.id) yalnızca NULL olmayan satırları saydığı için boş bölüm 0 döner.',
    ),
    warning(
      'JOIN sonrası satır çoğalması',
      'Birçok satırla eşleşen JOIN, toplamları şişirir. Çoklu ilişkide önce DISTINCT veya alt sorgu ile tekilleştirip sonra toplam alın.',
    ),
    expandable(
      'USING ve doğal birleştirme',
      'Aynı ada sahip anahtarlarda ON a.id = b.id yerine USING (id) kısa yazılır. Okunabilirlik artar; ancak sütun adlarını açıkça belirtmek bakım açısından daha güvenlidir.',
    ),
    summary([
      'INNER JOIN yalnızca eşleşen satırları, LEFT JOIN tüm sol satırları getirir.',
      'COUNT(o.id) NULL satırları saymaz; boş grup 0 verir.',
      'Anti-join LEFT JOIN + IS NULL ile yazılır.',
      'Çoklu eşleşme toplamları şişirebilir.',
    ]),
    refs([
      { title: 'PostgreSQL — Tablo İfadeleri ve JOIN', url: 'https://www.postgresql.org/docs/current/queries-table-expressions.html' },
      { title: 'SQLite — JOIN', url: 'https://www.sqlite.org/lang_select.html#fromclause' },
    ]),
  ],

  'lesson-beun-sql-m2-l2': [
    heading('Pekiştirme: Gruplama ve Aggregate Doğruluğu'),
    term('Aggregate fonksiyonu', 'Birden çok satırı tek değere indirger: COUNT, SUM, AVG, MIN, MAX.'),
    term('HAVING', 'Gruplama sonrası grupları filtreler; WHERE satırları, HAVING grupları süzer.'),
    table(
      ['Cümle', 'Ne zaman çalışır', 'Filtrelediği'],
      [
        ['WHERE', 'Gruplamadan önce', 'Satırlar'],
        ['GROUP BY', 'Gruplama', 'Satırları gruplara böler'],
        ['HAVING', 'Gruplamadan sonra', 'Gruplar'],
      ],
      'WHERE ve HAVING ayrımı',
    ),
    check(
      '“Toplam harcaması 1000’i aşan müşteriler” filtresi hangi cümle ile yazılır?',
      [
        { label: 'HAVING SUM(tutar) > 1000', correct: true },
        { label: 'WHERE tutar > 1000', correct: false },
        { label: 'ORDER BY tutar > 1000', correct: false },
      ],
      'Toplam bir aggregate olduğu için grup sonrası HAVING ile filtrelenir.',
    ),
    predict(
      'SELECT musteri, SUM(tutar) AS toplam\nFROM siparis\nGROUP BY musteri\nORDER BY toplam DESC;',
      'sql',
      'Müşteri başına toplam tutar, en yüksekten alta sıralı',
      'GROUP BY müşteri satırları gruplar, SUM her grubu toplar, ORDER BY azalan sıralar.',
    ),
    warning(
      'GROUP BY dışında kalan sütun',
      'SELECT musteri, tarih, SUM(tutar) ... GROUP BY musteri yazmak, standartlara aykırı ve belirsiz sonuç üretebilir. Gruplanmayan her sütun aggregate içinde olmalı ya da GROUP BY’a eklenmelidir.',
    ),
    expandable(
      'FILTER ve koşullu aggregate',
      'SUM(tutar) FILTER (WHERE durum = \'odendi\') yalnızca ödenen siparişleri toplar. PostgreSQL 9.4+ destekler; SQLite’ta SUM(CASE WHEN durum=\'odendi\' THEN tutar ELSE 0 END) eşdeğerdir.',
    ),
    summary([
      'Aggregate fonksiyonları çok satırı tek değere indirger.',
      'WHERE satırları, HAVING grupları filtreler.',
      'GROUP BY dışındaki sütunlar aggregate olmalıdır.',
      'Koşullu toplam için FILTER veya CASE kullanın.',
    ]),
    refs([
      { title: 'PostgreSQL — Aggregate Fonksiyonlar', url: 'https://www.postgresql.org/docs/current/functions-aggregate.html' },
      { title: 'SQLite — Aggregate Fonksiyonlar', url: 'https://www.sqlite.org/lang_aggfunc.html' },
    ]),
  ],

  'lesson-beun-sql-m3-l1': [
    heading('Pekiştirme: İşlem Güvenliği ve Parametreler'),
    term('Transaction', 'BEGIN ile başlayıp COMMIT veya ROLLBACK ile biten atomik iş birimi. Hata durumunda tümü geri alınır.'),
    term('SQL enjeksiyonu', 'Kullanıcı girdisinin sorgu metnine kod olarak karışması. Parametreli sorgular girdiyi veri olarak bağlar, kod olarak yorumlatmaz.'),
    table(
      ['ACID', 'Anlamı', 'Sağladığı'],
      [
        ['Atomicity', 'Ya hep ya hiç', 'Yarım güncelleme olmaz'],
        ['Consistency', 'Kurallara uyum', 'Kısıtlar korunur'],
        ['Isolation', 'Eşzamanlılık ayrımı', 'Çakışan işlemler yalıtılır'],
        ['Durability', 'Kalıcılık', 'Commit sonrası kayıt korunur'],
      ],
      'ACID ilkeleri',
    ),
    check(
      'Bir transaction içinde hata oluştuğunda ROLLBACK ne yapar?',
      [
        { label: 'İşlem başladığından beri yapılan değişiklikleri geri alır', correct: true },
        { label: 'Yalnızca son INSERT’i siler', correct: false },
        { label: 'Tabloyu tamamen boşaltır', correct: false },
      ],
      'ROLLBACK tüm işlem değişikliklerini başlangıç durumuna döndürür.',
    ),
    predict(
      'BEGIN;\nINSERT INTO notlar (ad) VALUES (\'Deneme\');\nROLLBACK;\nSELECT COUNT(*) FROM notlar;',
      'sql',
      '0 (eklenen satır yok)',
      'ROLLBACK eklenen satırı iptal eder; tablo işlem öncesi durumuna döner.',
    ),
    warning(
      'Sorguya string birleştirme ile değer gömmek',
      '"SELECT * FROM k WHERE ad = \'" + ad + "\'" kalıbı enjeksiyona açıktır. WHERE ad = ? parametresi veya sürücünün named parameter API’si kullanılmalıdır.',
    ),
    expandable(
      'İzolasyon düzeyleri',
      'READ COMMITTED (PostgreSQL varsayılanı) her ifadede güncel commit’li veriyi görür; REPEATABLE READ işlem boyunca tutarlı anlık görüntü verir; SERIALIZABLE en güçlü yalıtımı sağlar, çakışmalarda yeniden deneme gerekebilir.',
    ),
    summary([
      'Transaction ya hep ya hiç çalışır; ROLLBACK geri alır.',
      'ACID güvenilir veri işleminin temelidir.',
      'Parametreli sorgular SQL enjeksiyonunu engeller.',
      'İzolasyon düzeyi eşzamanlı davranışı belirler.',
    ]),
    refs([
      { title: 'PostgreSQL — Transactions', url: 'https://www.postgresql.org/docs/current/tutorial-transactions.html' },
      { title: 'OWASP — SQL Injection', url: 'https://owasp.org/www-community/attacks/SQL_Injection' },
    ]),
  ],

  'lesson-beun-sql-m3-l2': [
    heading('Pekiştirme: Idempotent Yükleme ve Geri Alma'),
    term('Idempotent', 'Aynı işlemin birden çok kez çalıştırılmasının sonucu değiştirmemesi. INSERT ... ON CONFLICT bu davranışı sağlar.'),
    term('UPSERT', 'Kayıt varsa güncelle, yoksa ekle. PostgreSQL ON CONFLICT, SQLite ON CONFLICT ile yazılır.'),
    table(
      ['İhtiyaç', 'Sorgu kalıbı', 'Garanti'],
      [
        ['Tekrar yükleme', 'INSERT ... ON CONFLICT(id) DO NOTHING', 'Çift kayıt oluşmaz'],
        ['Güncelle-veya-ekle', 'INSERT ... ON CONFLICT(id) DO UPDATE', 'Tek satır tutarlı'],
        ['Güvenli işlem', 'BEGIN ... COMMIT / ROLLBACK', 'Yarım veri kalmaz'],
      ],
      'Idempotent veri yükleme kalıpları',
    ),
    check(
      'Bir seed betiğini iki kez çalıştırdığınızda verinin çoğalmaması hangi özelliktir?',
      [
        { label: 'Idempotentlik', correct: true },
        { label: 'Normalizasyon', correct: false },
        { label: 'İzolasyon', correct: false },
      ],
      'Idempotent işlem tekrarlandığında aynı sonucu verir; çift kayıt oluşturmaz.',
    ),
    warning(
      'WHERE içermeyen UPDATE',
      'UPDATE notlar SET puan = 100; tüm satırları değiştirir. Hedefi WHERE ile sınırlayın ve önce SELECT ile doğrulayın; üretimde transaction içinde deneyin.',
    ),
    expandable(
      'Yedek ve geri dönüş planı',
      'Büyük veri yüklemesinden önce şemanın ve kritik tabloların yedeğini alın. Migration’ları sürüm numarasıyla ileri yönlü uygulayın; geri dönüş için yıkıcı DELETE yerine yeni düzeltici migration yazmayı tercih edin.',
    ),
    summary([
      'Idempotent yükleme tekrar çalıştırmada çoğaltmaz.',
      'ON CONFLICT / UPSERT ekle-veya-güncelle sağlar.',
      'WHERE’siz UPDATE tüm tabloyu değiştirir; dikkat edin.',
      'Migration öncesi yedek ve geri dönüş planı şarttır.',
    ]),
    refs([
      { title: 'SQLite — UPSERT', url: 'https://www.sqlite.org/lang_upsert.html' },
      { title: 'PostgreSQL — INSERT ON CONFLICT', url: 'https://www.postgresql.org/docs/current/sql-insert.html' },
    ]),
  ],

  /* =========================== GÜVENLİK =========================== */
  'lesson-beun-sec-m1-l1': [
    heading('Pekiştirme: Parola Gücünü Ölçmek'),
    term('Entropy (entropi)', 'Parolanın tahmin edilmesi için gereken belirsizliğin ölçüsü. Uzunluk ve karakter çeşitliliği arttıkça artar.'),
    term('Credential stuffing', 'Sızmış kullanıcı/parola çiftlerini başka sitelerde deneyen otomatik saldırı. Parola tekrarı bu saldırıyı mümkün kılar.'),
    table(
      ['Yöntem', 'Güç', 'Not'],
      [
        ['Kısa karma parola', 'Düşük', 'Tahmin ve kaba kuvvete açık'],
        ['Uzun parola cümlesi', 'Yüksek', '4-6 kelime, ezberlenebilir'],
        ['Parola yöneticisi', 'Çok yüksek', 'Her hesap için benzersiz'],
      ],
      'Parola yaklaşımlarının karşılaştırması',
    ),
    check(
      'Aynı parolayı birden çok hesapta kullanmak neden risklidir?',
      [
        { label: 'Bir sitedeki sızıntı tüm hesapları ele geçirmeye imkân verir', correct: true },
        { label: 'Parolayı daha zor ezberlenir hale getirir', correct: false },
        { label: 'Şifreleme algoritmasını zayıflatır', correct: false },
      ],
      'Credential stuffing, sızan tek parolayla diğer hesapları dener.',
    ),
    warning(
      'Tahmin edilebilir kalıplar ve kişisel bilgi',
      'Doğum tarihi, isim + yıl veya “Parola123!” gibi kalıplar sözlük saldırılarında ilk denenir. Kişisel bilgi içermeyen uzun ve benzersiz parola cümleleri kullanın.',
    ),
    expandable(
      'Diceware benzeri parola cümlesi',
      'Rastgele seçilmiş 5-6 kelimeden oluşan parola cümlesi yüksek entropi ve ezberlenebilirlik sunar. Parolayı yalnızca güvenilir bir parola yöneticisinde saklayın; tarayıcı senkronizasyonunun cihaz güvenliğine bağlı olduğunu unutmayın.',
    ),
    summary([
      'Parola tekrarı bir sızıntıyı tüm hesaplara yayar.',
      'Uzunluk ve benzersizlik gücün temelidir.',
      'Parola yöneticisi her hesap için rastgele parola üretir.',
      'Kişisel bilgi ve yaygın kalıplardan kaçının.',
    ]),
    refs([
      { title: 'NIST SP 800-63B — Dijital Kimlik Doğrulama', url: 'https://pages.nist.gov/800-63-3/sp800-63b.html' },
      { title: 'OWASP — Kimlik Bilgisi Doldurma', url: 'https://owasp.org/www-community/attacks/Credential_stuffing' },
    ]),
  ],

  'lesson-beun-sec-m1-l2': [
    heading('Pekiştirme: MFA Yöntemlerini Katmanlamak'),
    term('TOTP', 'Zamana bağlı tek kullanımlık kod; kimlik doğrulama uygulaması ile sunucu arasında paylaşılan anahtardan üretilir.'),
    term('Passkey / FIDO2', 'Cihaza bağlı, oltalama dirençli açık anahtarlı kimlik doğrulama. Sunucuda parola benzeri sır saklanmaz.'),
    table(
      ['Yöntem', 'Oltalamaya direnç', 'Kullanım kolaylığı'],
      [
        ['SMS kodu', 'Düşük', 'SIM takas riski'],
        ['TOTP uygulaması', 'Orta', 'Kod elle girilir'],
        ['Passkey / FIDO2', 'Yüksek', 'Biyometri/cihaz kilidi'],
      ],
      'MFA yöntemlerinin karşılaştırması',
    ),
    check(
      'Hangi çok faktörlü yöntem oltalama (phishing) saldırılarına karşı en dirençlidir?',
      [
        { label: 'Passkey / FIDO2', correct: true },
        { label: 'SMS ile gelen kod', correct: false },
        { label: 'Güvenlik sorusu', correct: false },
      ],
      'Passkey, alan adına bağlı açık anahtar kullandığı için sahte sitede çalışmaz.',
    ),
    warning(
      'Beklenmeyen MFA isteğini onaylamak',
      'Hesabınıza ait olmayan bir giriş onayı istendiğinde reddedin ve parolayı değiştirin. Onay yorgunluğu (MFA fatigue) saldırılarının hedefi budur.',
    ),
    expandable(
      'Numara eşleştirme ve bağlam',
      'Modern uygulamalar, giriş ekranındaki sayıyı onay ekranında göstermenizi ister. Bu, yanlışlıkla onaylamayı ve kör onay saldırılarını azaltır. Mümkünse yedek anahtarı güvenli bir yerde saklayın.',
    ),
    summary([
      'MFA ikinci bir faktörle hesabı korur.',
      'Passkey oltalama dirençli en güçlü yaygın yöntemdir.',
      'Beklenmeyen onay isteklerini reddedin.',
      'Yedek MFA yöntemini güvenli saklayın.',
    ]),
    refs([
      { title: 'CISA — Çok Faktörlü Kimlik Doğrulama', url: 'https://www.cisa.gov/secure-our-world/use-multifactor-authentication' },
      { title: 'FIDO Alliance — Passkeys', url: 'https://fidoalliance.org/passkeys/' },
    ]),
  ],

  'lesson-beun-sec-m2-l1': [
    heading('Pekiştirme: Alan Adını Okumak'),
    term('Kayıtlı alan adı (registered domain)', 'Bağlantının gerçek sahibini belirleyen kök alan adı (ör. ornek.com). Alt alan adları (guvenli.ornek.com) sahibi değiştirmez.'),
    term('Typosquatting', 'Tanınmış alan adına benzer yazımla (ornek.com → ornek.co) kandırma taktiği.'),
    table(
      ['URL parçası', 'Örnek', 'Dikkat'],
      [
        ['Alt alan adı', 'beun.secure-login.com', 'Sahibi secure-login.com'],
        ['Kayıtlı alan', 'secure-login.com', 'Gerçek sahip bu'],
        ['Yol', '/ogrenci/giris', 'Sahip hakkında bilgi vermez'],
      ],
      'URL anatomisi',
    ),
    check(
      'https://beun.ogrenci-giris.com/adres adresinde kayıtlı alan adı hangisidir?',
      [
        { label: 'ogrenci-giris.com', correct: true },
        { label: 'beun.ogrenci-giris.com', correct: false },
        { label: 'adres', correct: false },
      ],
      'Kayıtlı alan adı en sağdaki iki etikettir; burada ogrenci-giris.com.',
    ),
    warning(
      'Aciliyet ve tehdit dili',
      '“Hesabınız 24 saat içinde kapatılacak” gibi aciliyet baskısı, düşünmeden tıklamayı hedefler. Bağlantıya tıklamadan alan adını inceleyin ve resmî uygulamadan giriş yapın.',
    ),
    expandable(
      'Uluslararası alan adı benzerleri (IDN)',
      'Kiril veya benzer görünümlü karakterlerle yazılan alan adları, Latin harflerle karıştırılabilir. Tarayıcının adres çubuğunda gösterdiği kodlanmış biçime dikkat edin.',
    ),
    summary([
      'Gerçek sahip kayıtlı alan adıdır; alt alan adı değildir.',
      'Typosquatting küçük yazım farklarıyla kandırır.',
      'Aciliyet dili phishing’in güçlü işaretidir.',
      'Bağlantıya tıklamadan adresi doğrulayın.',
    ]),
    refs([
      { title: 'CISA — Oltalama Saldırılarını Tanıma', url: 'https://www.cisa.gov/secure-our-world/recognize-and-report-phishing' },
      { title: 'OWASP — Phishing', url: 'https://owasp.org/www-community/attacks/Phishing' },
    ]),
  ],

  'lesson-beun-sec-m2-l2': [
    heading('Pekiştirme: Halka Açık Ağlarda Savunma'),
    term('MITM (aradaki adam)', 'Saldırganın iki taraf arasındaki trafiği dinlediği veya değiştirdiği saldırı.'),
    term('VPN', 'Trafiği şifreli bir tünelden geçirerek yerel ağ dinleyicilerine karşı gizleyen çözüm.'),
    table(
      ['Risk', 'Azaltma', 'Not'],
      [
        ['Açık ağda dinleme', 'HTTPS + VPN', 'HTTP asla kullanılmamalı'],
        ['Sahte erişim noktası', 'Ağ adını doğrulama', 'Otomatik bağlanmayı kapat'],
        ['Paylaşım açık kalması', 'Dosya paylaşımını kapat', 'Görünür cihazları azalt'],
      ],
      'Halka açık ağ riskleri ve önlemleri',
    ),
    check(
      'Halka açık Wi-Fi’de HTTPS kullanmak neyi garanti etmez?',
      [
        { label: 'Bağlandığınız sitenin güvenilir olduğunu', correct: true },
        { label: 'Trafiğin şifreli taşındığını', correct: false },
        { label: 'Aradaki dinleyicinin içeriği okuyamamasını', correct: false },
      ],
      'HTTPS kanalı korur; sahte site yine sertifika alabilir. Alan adı ve site güvenilirliği ayrıca doğrulanmalı.',
    ),
    warning(
      '“Ücretsiz Wi-Fi” için sahte erişim noktaları',
      'Havalimanı veya kafe adıyla birebir aynı görünen sahte ağlar parola toplar. Görevliye ağ adını sorun, otomatik bağlanmayı kapatın.',
    ),
    expandable(
      'Captive portal tuzakları',
      'Giriş sayfası isteyen portallar parola veya kart bilgisi isteyebilir. Gerçek portal genellikle yalnızca kabul onayı ister; hassas bilgi girmeyin.',
    ),
    summary([
      'Halka açık ağlarda trafik dinlenebilir.',
      'HTTPS ve VPN koruma sağlar; HTTP’den kaçının.',
      'Sahte erişim noktalarına karşı ağ adını doğrulayın.',
      'Dosya paylaşımını kapatın.',
    ]),
    refs([
      { title: 'CISA — Halka Açık Wi-Fi Güvenliği', url: 'https://www.cisa.gov/secure-our-world/public-wifi' },
      { title: 'OWASP — Transport Layer Protection', url: 'https://owasp.org/www-project-top-ten/' },
    ]),
  ],

  'lesson-beun-sec-m3-l1': [
    heading('Pekiştirme: En Az Yetki ve Güncelleme Disiplini'),
    term('En az yetki ilkesi', 'Her kullanıcı ve uygulamanın yalnızca görevini yapmak için gereken en dar izinlere sahip olması.'),
    term('CVE', 'Kamuya açık güvenlik açığı kaydı. Güncellemeler bu kayıtlı açıkları kapatır.'),
    table(
      ['İzin', 'Neden dar tutulur', 'Örnek'],
      [
        ['Konum', 'Gereksiz takip riski', 'Yalnızca kullanım anında'],
        ['Kamera/Mikrofon', 'Gizli kayıt riski', 'Uygulama içinde sor'],
        ['Kişiler', 'Veri sızıntısı', 'Gerekmiyorsa reddet'],
      ],
      'Mobil izinlerin daraltılması',
    ),
    check(
      'Bir uygulama yalnızca hesapları düzenlemek için kullanılıyorsa hangi ilke geçerlidir?',
      [
        { label: 'En az yetki: yalnızca gerekli izinler verilmeli', correct: true },
        { label: 'Tüm izinler verilmeli ki sorun çıkmasın', correct: false },
        { label: 'İzinler önemsizdir', correct: false },
      ],
      'En az yetki ilkesi, gereksiz izinlerin saldırı yüzeyini artırmasını engeller.',
    ),
    warning(
      'Kaynağı bilinmeyen uygulama yüklemek',
      'Resmî mağaza dışından yüklenen uygulamalar güncelleme almaz ve kötü amaçlı olabilir. Yalnızca güvenilir kaynaklardan yükleyin.',
    ),
    expandable(
      'Otomatik güncelleme dengesi',
      'İşletim sistemi ve tarayıcı otomatik güncellemesi açık olmalıdır. Kurumsal ortamda test edilmiş sürüm halkası kullanılır; kişisel cihazda en kısa sürede yamayı uygulamak riski azaltır.',
    ),
    summary([
      'En az yetki ilkesi saldırı yüzeyini küçültür.',
      'Güncellemeler bilinen açıkları kapatır.',
      'Bilinmeyen kaynaklardan uygulama yüklemeyin.',
      'Otomatik güncellemeyi açık tutun.',
    ]),
    refs([
      { title: 'CISA — Yazılımınızı Güncelleyin', url: 'https://www.cisa.gov/secure-our-world/update-your-software' },
      { title: 'OWASP Top 10 — Güvenlik Yapılandırma Hataları', url: 'https://owasp.org/www-project-top-ten/' },
    ]),
  ],

  'lesson-beun-sec-m3-l2': [
    heading('Pekiştirme: 3-2-1 Kuralını Uygulamak'),
    term('3-2-1 kuralı', 'En az 3 kopya, 2 farklı ortam, 1 kopya çevrimdışı/başka konumda.'),
    term('Değiştirilemez yedek', 'Belirli süre silinemeyen/üzerine yazılamayan yedek kopya; fidye yazılımına karşı direnç sağlar.'),
    table(
      ['Kopya', 'Ortam', 'Amaç'],
      [
        ['1', 'Cihaz', 'Günlük çalışma'],
        ['2', 'Yerel harici disk/NAS', 'Hızlı geri dönüş'],
        ['3', 'Çevrimdışı/bulut', 'Cihaz kaybı ve fidye yazılımı'],
      ],
      '3-2-1 yedekleme yerleşimi',
    ),
    check(
      '3-2-1 kuralındaki “1” neyi ifade eder?',
      [
        { label: 'En az bir kopyanın çevrimdışı veya ayrı konumda olması', correct: true },
        { label: 'Yedeklerin yılda bir kez alınması', correct: false },
        { label: 'Yalnızca tek cihaz kullanılması', correct: false },
      ],
      'Bir kopya çevrimdışı olmalı ki fidye yazılımı ona ulaşamasın.',
    ),
    warning(
      'Geri dönüşü test edilmeyen yedek',
      'Yedeğin var olması yeterli değildir; düzenli geri dönüş testi olmayan yedek güvenilir değildir. Ayda bir küçük dosya geri yükleme denemesi yapın.',
    ),
    expandable(
      'Fidye yazılımına dirençli saklama',
      'Yedek diski normalde bağlı değilse sadece yedekleme anında bağlanmalı. Bulut tarafında sürümleme ve nesne kilidi (object lock) aktif edilerek silme/şifreleme engellenir.',
    ),
    summary([
      '3-2-1 üç kopya, iki ortam ve bir çevrimdışı kopya ister.',
      'Değiştirilemez yedek fidye yazılımına direnir.',
      'Yedek ancak geri dönüş testiyle güvenilirdir.',
      'Kritik veriyi otomatik ve düzenli yedekleyin.',
    ]),
    refs([
      { title: 'CISA — Verilerinizi Yedekleyin', url: 'https://www.cisa.gov/secure-our-world/back-up-your-data' },
      { title: 'CISA — Fidye Yazılımı Rehberi', url: 'https://www.cisa.gov/stopransomware' },
    ]),
  ],

  /* ============================== AI ============================== */
  'lesson-beun-ai-m1-l1': [
    heading('Pekiştirme: Yaklaşımları Ayırt Etmek'),
    term('Model', 'Veriden örüntü öğrenen ve girdiye çıktı üreten matematiksel yapı.'),
    term('Özellik (feature) / etiket (label)', 'Modelin girdisi olarak kullanılan ölçülebilir değişkenler ve tahmin edilmek istenen hedef değer.'),
    table(
      ['Yaklaşım', 'Veri ihtiyacı', 'Örnek'],
      [
        ['Kural tabanlı', 'Az', 'Vergi dilimi hesaplama'],
        ['Makine öğrenmesi', 'Örnek veri', 'Spam sınıflandırma'],
        ['Derin öğrenme', 'Büyük veri', 'Görüntü tanıma'],
      ],
      'Probleme göre çözüm yaklaşımı',
    ),
    check(
      'Kuralları açıkça bilinen bir hesaplama için hangi yaklaşım genellikle daha uygundur?',
      [
        { label: 'Kural tabanlı yazılım', correct: true },
        { label: 'Derin öğrenme modeli', correct: false },
        { label: 'Kümeleme', correct: false },
      ],
      'Kurallar nettir ve veri azsa deterministik kural tabanlı çözüm daha güvenilirdir.',
    ),
    warning(
      'Her otomasyonu “yapay zekâ” saymak',
      'Sabit kurallarla çalışan otomasyon makine öğrenmesi değildir. Terimleri doğru kullanmak, beklentileri ve risk değerlendirmesini doğru kurmayı sağlar.',
    ),
    expandable(
      'Gözetimli ve gözetimsiz öğrenme',
      'Etiketli veriyle eğitim gözetimli öğrenmedir (sınıflandırma, regresyon). Etiketsiz veride yapı arayan yaklaşım gözetimsizdir (kümeleme). Pekiştirmeli öğrenme ise ödül sinyaliyle deneme yanılma yapar.',
    ),
    summary([
      'Kural tabanlı sistemler açık mantıkla çalışır, veri gerektirmez.',
      'Makine öğrenmesi örneklerden örüntü öğrenir.',
      'Derin öğrenme büyük veri ve karmaşık örüntüler için uygundur.',
      'Terimleri doğru kullanmak risk değerlendirmesini doğru kurar.',
    ]),
    refs([
      { title: 'Google — Machine Learning Crash Course', url: 'https://developers.google.com/machine-learning/crash-course' },
      { title: 'scikit-learn — Kullanıcı Rehberi', url: 'https://scikit-learn.org/stable/user_guide.html' },
    ]),
  ],

  'lesson-beun-ai-m1-l2': [
    heading('Pekiştirme: Problem Türünü Doğru Seçmek'),
    term('Sınıflandırma', 'Girdiyi önceden tanımlı kategorilerden birine atama (ör. spam/değil).'),
    term('Regresyon', 'Sürekli sayısal bir değer tahmini (ör. fiyat, sıcaklık).'),
    table(
      ['Senaryo', 'Problem türü', 'Hedef'],
      [
        ['E-posta spam mı', 'Sınıflandırma', 'Kategori'],
        ['Ev fiyatı tahmini', 'Regresyon', 'Sürekli sayı'],
        ['Müşteri segmentleri', 'Kümeleme', 'Grup'],
      ],
      'Senaryo → problem türü eşlemesi',
    ),
    check(
      '“Yarın hava sıcaklığını derece olarak tahmin et” hangi problem türüdür?',
      [
        { label: 'Regresyon', correct: true },
        { label: 'Sınıflandırma', correct: false },
        { label: 'Kümeleme', correct: false },
      ],
      'Sürekli sayısal çıktı tahmini regresyondur.',
    ),
    warning(
      'Sürekli hedefi sınıflandırma sanmak',
      'Fiyat gibi sürekli bir değeri kategorilere bölmek bilgi kaybına yol açar. Hedef değişkenin sürekli mi kategorik mi olduğunu önce netleştirin.',
    ),
    expandable(
      'Zaman serisi ve özel yapılar',
      'Zaman sıralı veride komşu gözlemler bağımlıdır; rastgele eğitim/test ayrımı yerine kronolojik ayrım gerekir. Aksi halde geçmişten geleceği “sızdırırsınız”.',
    ),
    summary([
      'Sınıflandırma kategorik, regresyon sayısal hedef tahmin eder.',
      'Kümeleme etiketsiz veride grup arar.',
      'Hedef değişkenin türü yaklaşımı belirler.',
      'Zaman serisinde kronolojik ayrım şarttır.',
    ]),
    refs([
      { title: 'scikit-learn — Öğrenme Yöntemleri', url: 'https://scikit-learn.org/stable/supervised_learning.html' },
      { title: 'scikit-learn — Kümeleme', url: 'https://scikit-learn.org/stable/modules/clustering.html' },
    ]),
  ],

  'lesson-beun-ai-m2-l1': [
    heading('Pekiştirme: Genelleme ve Sızıntı'),
    term('Aşırı öğrenme (overfitting)', 'Modelin eğitim verisini ezberleyip yeni veride başarısız olması.'),
    term('Veri sızıntısı (leakage)', 'Test bilgisinin eğitim sürecine karışması; metrikleri gerçekçi olmayan biçimde yükseltir.'),
    table(
      ['Belirti', 'Olası neden', 'Çözüm'],
      [
        ['Eğitim doğruluğu yüksek, test düşük', 'Aşırı öğrenme', 'Basitleştirme, düzenlileştirme'],
        ['Test doğruluğu şüpheli yüksek', 'Veri sızıntısı', 'Ayrımı baştan düzgün kur'],
        ['Her iki metrik de düşük', 'Yetersiz öğrenme', 'Daha iyi özellik/model'],
      ],
      'Model performansı teşhis tablosu',
    ),
    check(
      'Ayrı test kümesi kullanmanın temel amacı nedir?',
      [
        { label: 'Modelin görmediği veride genellemesini ölçmek', correct: true },
        { label: 'Eğitimi hızlandırmak', correct: false },
        { label: 'Veri boyutunu artırmak', correct: false },
      ],
      'Test kümesi, modelin ezberleyip ezberlemediğini görünmeyen veride ölçer.',
    ),
    warning(
      'Bölmeden önce tüm veri üzerinde ön işleme yapmak',
      'Ölçekleme veya eksik değer doldurmayı tüm veri üzerinde yapıp sonra bölmek sızıntı yaratır. Ön işleme yalnızca eğitim kümesinde öğrenilmeli, teste uygulanmalıdır.',
    ),
    expandable(
      'Çapraz doğrulama',
      'Veri azsa k-katlı çapraz doğrulama her katı sırayla test ederek daha güvenilir performans tahmini verir. Sonuç, tek bir bölmeye bağlı şansı azaltır.',
    ),
    summary([
      'Test kümesi genellemeyi ölçer.',
      'Aşırı öğrenme eğitimde iyi, testte kötü sonuçtur.',
      'Ön işleme eğitim kümesinde öğrenilmeli.',
      'Çapraz doğrulama güvenilir tahmin sağlar.',
    ]),
    refs([
      { title: 'scikit-learn — Model Seçimi ve Değerlendirme', url: 'https://scikit-learn.org/stable/model_selection.html' },
      { title: 'Google — Overfitting ve Regularization', url: 'https://developers.google.com/machine-learning/crash-course/regularization-for-simplicity' },
    ]),
  ],

  'lesson-beun-ai-m2-l2': [
    heading('Pekiştirme: Metrikleri Doğru Okumak'),
    term('Precision', 'Pozitif diye işaretlenenlerin ne kadarının gerçekten pozitif olduğu.'),
    term('Recall (duyarlılık)', 'Gerçek pozitiflerin ne kadarının yakalandığı.'),
    table(
      ['Metrik', 'Formül', 'Ne zaman öncelikli'],
      [
        ['Precision', 'TP / (TP + FP)', 'Yanlış alarm maliyetliyse'],
        ['Recall', 'TP / (TP + FN)', 'Kaçırma maliyetliyse'],
        ['F1', '2PR / (P + R)', 'Denge gerektiğinde'],
      ],
      'Precision, recall ve F1',
    ),
    check(
      'Bir hastalık taramasında hasta kişilerin kaçırılmaması kritikse hangi metrik önceliklidir?',
      [
        { label: 'Recall', correct: true },
        { label: 'Precision', correct: false },
        { label: 'Doğruluk (accuracy)', correct: false },
      ],
      'Kaçırma maliyeti yüksekse recall (duyarlılık) önceliklidir.',
    ),
    warning(
      'Dengesiz veride yalnızca doğruluk (accuracy) kullanmak',
      '%95 negatif sınıftan oluşan veride her şeye “negatif” diyen model %95 doğruluk gösterir ama işe yaramaz. Precision, recall ve F1 birlikte okunmalıdır.',
    ),
    expandable(
      'ROC-AUC ve PR-AUC',
      'Sınıf dengesi bozukken precision-recall eğrisi (PR-AUC) ROC-AUC’tan daha bilgilendirici olabilir çünkü negatiflerin baskınlığından daha az etkilenir.',
    ),
    summary([
      'Precision yanlış alarmı, recall kaçırmayı ölçer.',
      'Hata maliyetine göre metrik seçin.',
      'Dengesiz veride accuracy tek başına yanıltır.',
      'F1 iki metriği dengeler.',
    ]),
    refs([
      { title: 'scikit-learn — Model Değerlendirme Metrikleri', url: 'https://scikit-learn.org/stable/modules/model_evaluation.html' },
      { title: 'Google — Classification Metrikleri', url: 'https://developers.google.com/machine-learning/crash-course/classification/true-false-positive-negative' },
    ]),
  ],

  'lesson-beun-ai-m3-l1': [
    heading('Pekiştirme: Halüsinasyonu Yakalamak'),
    term('Halüsinasyon', 'Modelin emin bir dille yanlış veya uydurma bilgi üretmesi.'),
    term('Grounding (dayandırma)', 'Yanıtı güvenilir kaynaklara bağlayarak doğrulama; retrieval-augmented generation (RAG) bu ilkeyi uygular.'),
    table(
      ['İddia türü', 'Doğrulama adımı', 'Kaynak'],
      [
        ['Sürüm/tarih', 'Resmî dokümantasyon', 'Ürünün kendi sitesi'],
        ['Sayısal veri', 'Birincil rapor', 'Kurum yayını'],
        ['Alıntı', 'Kaynağın tam metni', 'Orijinal makale'],
      ],
      'İddia türüne göre doğrulama',
    ),
    check(
      'Bir dil modelinin ürettiği teknik bilgiyi doğrulamanın en güvenilir yolu nedir?',
      [
        { label: 'Resmî birincil dokümantasyonla karşılaştırmak', correct: true },
        { label: 'Modelden tekrar onay istemek', correct: false },
        { label: 'Aynı soruyu ikinci bir modele sormak', correct: false },
      ],
      'İkinci model de yanılabilir; birincil resmî kaynak esas alınmalıdır.',
    ),
    warning(
      'Akıcı ve emin üsluba güvenmek',
      'Dil modelleri yanlış bilgiyi de akıcı ve kendinden emin biçimde yazar. Üslup doğruluk kanıtı değildir; iddiaları bağımsız kaynaktan teyit edin.',
    ),
    expandable(
      'Sıcaklık (temperature) ve yaratıcılık',
      'Düşük sıcaklık daha tutarlı ve tekrarlanabilir çıktı verir; yüksek sıcaklık çeşitlilik artırır ama olgusal sapma riskini büyütebilir. Olgusal görevlerde düşük sıcaklık tercih edilir.',
    ),
    summary([
      'Halüsinasyon, emin dille sunulan yanlış bilgidir.',
      'İddiaları birincil resmî kaynakla doğrulayın.',
      'Akıcı üslup doğruluk kanıtı değildir.',
      'Olgusal görevlerde düşük sıcaklık ve dayandırma kullanın.',
    ]),
    refs([
      { title: 'NIST — AI Risk Management Framework', url: 'https://www.nist.gov/itl/ai-risk-management-framework' },
      { title: 'UNESCO — Eğitimde Üretken Yapay Zekâ Rehberi', url: 'https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research' },
    ]),
  ],

  'lesson-beun-ai-m3-l2': [
    heading('Pekiştirme: Doğrulama Raporunu Standartlaştırmak'),
    term('Birincil kaynak', 'Bilginin ilk ve asıl yayımlandığı kaynak (resmî dokümantasyon, standart, orijinal rapor).'),
    term('Yeniden üretilebilirlik', 'Aynı adımların aynı sonucu verecek biçimde kayıt altına alınması.'),
    table(
      ['Adım', 'Çıktı', 'Kanıt'],
      [
        ['İddia listesi', 'Doğrulanacak maddeler', 'Numaralı liste'],
        ['Kaynak eşleme', 'Her iddiaya URL', 'Birincil bağlantı'],
        ['Değerlendirme', 'Doğru/Yanlış/Eksik', 'Kısa gerekçe'],
        ['Düzeltme', 'Düzeltilmiş metin', 'Değişiklik notu'],
      ],
      'Doğrulama raporunun dört adımı',
    ),
    check(
      'Doğrulama raporunda her iddia için hangisi mutlaka kayıtlı olmalıdır?',
      [
        { label: 'Birincil kaynak bağlantısı ve gerekçe', correct: true },
        { label: 'Modelin ürettiği ilk metin', correct: false },
        { label: 'Sohbet oturumunun süresi', correct: false },
      ],
      'İzlenebilirlik için iddia → kaynak → değerlendirme zinciri kayıtlı olmalıdır.',
    ),
    warning(
      'Kaynak uydurmak veya bağlantıyı kontrol etmemek',
      'Modelin verdiği bağlantılar 404 veya alakasız olabilir. Her bağlantıyı açıp içeriğin iddiayı gerçekten desteklediğini doğrulayın.',
    ),
    expandable(
      'Prompt günlüğü tutmak',
      'Kullanılan prompt, model sürümü, tarih ve üretilen taslak; doğrulama adımlarıyla birlikte saklandığında süreç yeniden üretilebilir ve akademik dürüstlüğe uygun olur.',
    ),
    summary([
      'İddiaları numaralayıp birincil kaynakla eşleyin.',
      'Her değerlendirme gerekçeli olmalıdır.',
      'Bağlantıları açıp içeriği kontrol edin.',
      'Prompt ve sürüm bilgisini kaydedin.',
    ]),
    refs([
      { title: 'NIST — AI Risk Management Framework', url: 'https://www.nist.gov/itl/ai-risk-management-framework' },
      { title: 'OpenAI — Prompt Mühendisliği Rehberi', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ]),
  ],
};

let totalAppended = 0;
for (const slug of COURSES) {
  const file = path.join(COURSES_DIR, `${slug}.json`);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const mod of manifest.modules) {
    for (const lesson of mod.lessons) {
      const extra = ENRICHMENT[lesson.id];
      if (!extra) throw new Error(`Missing enrichment for ${lesson.id}`);
      const match = /^lesson-beun-([a-z]+)-m(\d)-l(\d)$/.exec(lesson.id);
      if (!match) throw new Error(`Unexpected lesson id ${lesson.id}`);
      const key = match[1];
      let position = lesson.blocks.reduce((max, block) => Math.max(max, block.position), 0);
      for (const block of extra) {
        position += 1;
        lesson.blocks.push({
          id: `blk-beun-${key}-m${match[2]}-l${match[3]}-${position}`,
          type: block.type,
          position,
          payload: block.payload,
        });
        totalAppended += 1;
      }
    }
  }
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`enriched ${slug}`);
}
console.log(`appended blocks: ${totalAppended}`);
