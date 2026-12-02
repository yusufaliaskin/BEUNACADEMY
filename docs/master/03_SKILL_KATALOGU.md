# Beün Academy — Skill kataloğu ve kullanım kanıtı

**Faz / sorumluluk:** F00 envanter; tüm fazlarda görev bazlı kullanım.

## SK-01 — Gerçek skill, gerçek erişim
Mevcut proje `.agents/skills`, `.agent/skills`, Codex oturumu/kurulu plugin skill envanteri ve güvenilir global konumları denetle. SKILL.md frontmatter, gerçek yol, upstream, sürüm/commit, lisans, erişim ve ilgili referans. Plan Modu'nda kurulum yok. Eski skill varlığı güncel erişim kanıtı değil. Gereksiz global kurulum veya bütün katalogu indirme yok. Göreve uygun bütün ilgili skill ve gereken referansı gerçek dosyadan oku; her pakette etkisini raporla. Skill yoksa resmî doküman kullan, adı uydurma. Ücretli EAS, özel veri paylaşımı ve script yetkisi ayrı onay.

## SK-02 — Kaynak adayları
Aşağıdaki bağlantılar gönderilen eski katalogdaki adaylardır; güncel erişim ve isimler uzman tarafından doğrulanacak. Son sütun bu paketteki görev alanını belirtir.

| Skill / beceri | Kaynak | Uygulama paketi |
|---|---|---|
| `expo-project-structure` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-project-structure | F00/F02 |
| `expo-router` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-router | Denetim, navigation, frontend |
| `expo-native-ui` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-native-ui | Frontend ve design system |
| `expo-ui` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-ui | Design system, native UI ve auth |
| `expo-data-fetching` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-data-fetching | Backend ve offline |
| `expo-module` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-module | Native materyal ve motion |
| `expo-dev-client` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-dev-client | Denetim, native ve release |
| `expo-upgrade` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-upgrade | Yalnız gerçek sürüm uyuşmazlığı |
| `supabase-postgres-best-practices` | https://github.com/supabase/agent-skills/tree/main/skills/supabase-postgres-best-practices | Database, learning ve güvenlik |
| `test-driven-development` | https://github.com/obra/superpowers/tree/main/skills/test-driven-development | Backend, database ve frontend davranış değişiklikleri |
| `systematic-debugging` | https://github.com/obra/superpowers/tree/main/skills/systematic-debugging | Gerçek bug/build hata halinde |
| `verification-before-completion` | https://github.com/obra/superpowers/tree/main/skills/verification-before-completion | Paket kapanışı, bağımsız QA |
| `subagent-driven-development` | https://github.com/obra/superpowers/tree/main/skills/subagent-driven-development | Sol, yalnız gerçek Codex çalışma şekliyle uyumlu ilkeleri |
| `writing-plans` / `brainstorming` | https://github.com/obra/superpowers/tree/main/skills | Plan denetimi ve sözleşme belirsizliği |

Expo indeks: https://docs.expo.dev/skills/ ve https://github.com/expo/skills . Supabase: https://github.com/supabase/agent-skills . Superpowers: https://github.com/obra/superpowers . Figma araştırması: yetkili Chrome ve yerel PNG; MCP kullanılmaz.

Daha önce bildirilen adaylar: figma-design-to-code, design-review, apple-design, expo-design-system, expo-animation, expo-overview, animation-performance, android-cli, a11y-debugging, task-execution, skill-source-audit, security-review, Karpathy rehberleri, UI UX Designer, Mobile App Builder ve Browser. Gerçekten kurulu ve göreve uygun olanı kullan. OMGSkills yalnız gerekli eksik beceriyi araştırmak için; erişim yoksa engeli bildir.

## SK-03 — Görev bazlı eşleme
| Görev | Kullanılacak doğrulanmış beceri |
|---|---|
| Denetim | writing-plans, expo-project-structure, skill-source-audit |
| Figma ve UI | figma-design-to-code, design-review, apple-design, expo-native-ui/design-system |
| Navigation/motion | expo-router, expo-animation, Reanimated/Gesture Handler rehberleri |
| Native | expo-module, expo-dev-client, android-cli, resmî Apple/AGSL |
| API/öğrenme/Studio | api-and-interface-design, expo-data-fetching, TDD |
| Supabase | supabase-postgres-best-practices, TDD, security-review |
| Offline | SQLite docs, expo-data-fetching, TDD, systematic-debugging |
| QA | verification-before-completion, a11y-debugging, design-review, systematic-debugging |

TDD: davranış değişikliği için önce yeniden üretilebilir başarısız test, minimal fix, geçiş ve refactor. Debugging: kök nedeni ve logları görmeden tahminle patch yok. Verification: güncel source snapshot ve gerçek komut/exit code. Skill manifesti yürütme sırasında docs/contracts/skills-inventory.md altında tek sahipçe tutulur.

## SK-04 — Resmî teknik başlangıç kaynakları
- Apple HIG materials: https://developer.apple.com/design/human-interface-guidelines/materials ; color: https://developer.apple.com/design/human-interface-guidelines/color ; https://developer.apple.com/design/human-interface-guidelines/ .
- Native iOS tabs: https://docs.expo.dev/router/advanced/native-tabs/ ; iOS gerçek Glass: https://docs.expo.dev/versions/latest/sdk/glass-effect/ . API ve availability gerçek SDK ile doğrulanır.
- Android AGSL: https://developer.android.com/develop/ui/views/graphics/agsl/using-agsl ; RuntimeShader: https://developer.android.com/reference/android/graphics/RuntimeShader .
- Reanimated: https://docs.swmansion.com/react-native-reanimated/ ; Gesture Handler: https://docs.swmansion.com/react-native-gesture-handler/ .
- SQLite: https://docs.expo.dev/versions/latest/sdk/sqlite/ ; SecureStore: https://docs.expo.dev/versions/latest/sdk/securestore/ .
- Supabase Auth/RLS: https://supabase.com/docs/guides/auth ; https://supabase.com/docs/guides/database/postgres/row-level-security ; https://supabase.com/docs/guides/storage/security/access-control .
- API contracts: `api-and-interface-design` varsa kullan; yoksa 08_BACKEND.md ve 09_DATABASE.md kontratları. React Native accessibility https://reactnative.dev/docs/accessibility ; WCAG 2.2 https://www.w3.org/TR/WCAG22/ .
- YouTube: https://developers.google.com/youtube/iframe_api_reference ve https://developers.google.com/youtube/terms/developer-policies-guide .
- Supabase local: https://supabase.com/docs/guides/local-development/cli/getting-started .
- Docker: https://docs.docker.com/desktop/setup/install/windows-install/ .
- Expo env: https://docs.expo.dev/guides/environment-variables/ .

## SK-05 — Terra ve Luna uygulama disiplini
Üç Terra tüm kurulu skill envanterini bir kez inceletir, her uygun beceriyi en az bir ilgili karta eşler; ilgisiz skill zorunlu çalıştırılmaz. Browser ile gerçek Figma, export ve Expo Web; Figma-design-to-code ilkeleri yalnız tarayıcı/PNG kanıtına uygulanır, MCP çağrısı yapılmaz. SQLite için Expo SQLite, SQLite resmi docs, transaction/migration, Node SQLite ve web WASM/OPFS desteği; Supabase skill yalnız korunacak sözleşme ve gelecekteki geçiş için. TDD, API design, security, verification, motion/a11y her uygun paketin başlangıcında gerçek SKILL.md okunur. Eksik beceriyi açık yaz; yetkisiz kurulum yok.
