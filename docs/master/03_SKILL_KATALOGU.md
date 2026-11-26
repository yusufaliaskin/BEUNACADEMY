# 03 | Gerçek Agent Skills kataloğu ve görev eşlemesi

**Politika:** Aşağıdaki kaynaklar 26.11.2026 tarihinde erişilebilir resmi doküman/repo aramasıyla veya önceki Swarm raporlarıyla belirlendi. Yerel bilgisayarda kurulum doğrulanmış değildir; önce `.agents/skills`, eski `.agent/skills`, global skill konumu (Antigravity dokümanına göre), varsa `INSTALLED-SKILLS.md` ve tool capabilities listesini denetle. Aynı skill'in farklı sürümlerini çakıştırma. `SKILL.md` frontmatter adı ile gerçek kaynağı eşleştir; link var diye skill aktif sayma. Yalnız gerekli skill'i proje kapsamında edin, kaynak/commit/lisans, script ve izinlerini oku. Referanslar dahil doğru `SKILL.md` yapısını koru; ücretli EAS, kurumsal veri yükleme veya global kurulum izinsiz yok. Resmi kaynakların güncel adı değişebilir; kanıtla. Bu dosya skill payload'ı veya otomatik install script değildir.

## 1. Doğrulanmış upstream kaynakları
| Skill / beceri | Kaynak | Uygulama paketi |
|---|---|---|
| `expo-project-structure` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-project-structure | P00, F1 |
| `expo-router` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-router | P00, F2, F3–F5 |
| `expo-native-ui` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-native-ui | F1–F5 |
| `expo-ui` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-ui | F1/F2/F5, native control uygunsa |
| `expo-data-fetching` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-data-fetching | B1–B4, D3 |
| `expo-module` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-module | F2 native cam |
| `expo-dev-client` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-dev-client | P00, F2, release |
| `expo-upgrade` | https://github.com/expo/skills/tree/main/plugins/expo/skills/expo-upgrade | Yalnız gerçek sürüm uyuşmazlığı |
| `supabase-postgres-best-practices` | https://github.com/supabase/agent-skills/tree/main/skills/supabase-postgres-best-practices | D1/D2/D4, B2/B4 |
| `test-driven-development` | https://github.com/obra/superpowers/tree/main/skills/test-driven-development | B/D ve davranış değiştiren F işleri |
| `systematic-debugging` | https://github.com/obra/superpowers/tree/main/skills/systematic-debugging | Gerçek bug/build hata halinde |
| `verification-before-completion` | https://github.com/obra/superpowers/tree/main/skills/verification-before-completion | Paket kapanışı, bağımsız QA |
| `subagent-driven-development` | https://github.com/obra/superpowers/tree/main/skills/subagent-driven-development | Neon, yalnız yerel çalışma şekliyle uyumlu ilkeleri |
| `writing-plans` / `brainstorming` | https://github.com/obra/superpowers/tree/main/skills | Yalnız sözleşme belirsizliğinde, bütün master'ı yeniden planlama yok |

Expo güncel indeks: https://github.com/expo/skills/blob/main/plugins/expo/skills/README.md ; https://docs.expo.dev/skills/ . Resmi Expo framework becerileri ile EAS servis becerilerini ayır. `eas-app-stores`, `eas-workflows`, `eas-simulator` vb. yalnız gerçek ihtiyaç ve maliyet onayı sonrası. Supabase kaynak deposu https://github.com/supabase/agent-skills . Superpowers https://github.com/obra/superpowers . Antigravity gerçek `/swarm` yürütümü https://antigravity.google/docs/swarm/ ; skill yolu https://antigravity.google/docs/skills . Superpowers scriptleri Windows/Git/worktree beklentisi taşıyabilir; incelemeden çalıştırma, ikinci ajan orkestrasyon döngüsü açma. Yalnız uygulanabilir review/TDD disiplinini kullan. 

## 2. Önceki Swarm raporunda kurulu olduğu bildirilen, yeniden doğrulanacak skills
`figma-design-to-code`, `design-review`, `apple-design`, `expo-design-system`, `expo-animation`, `animation-performance`, `android-cli`, `a11y-debugging`, `task-execution`, `skill-source-audit`, `security-review` (bazıları rule olabilir). Eski raporda `UI/UX Pro Max`, bağımsız `Android AGSL/RuntimeShader`, `SQLite Migration Safety`, birebir `Android Build and Release` adlı skill'ler yoktu. Yeni ortamda varsa kaynak/versiyon denetle. Skill yoksa ilgili resmi dokümantasyonu aç; başlık uydurma. Figma MCP kullanımı için resmi Figma MCP dokümanları https://developers.figma.com/docs/figma-mcp-server/ ; erişilebilir kurulu `figma-design-to-code` talimatını oku. UI/UX Pro Max opsiyonel, zorunlu kurulum değil. 

## 3. Kaynak ve platform uzmanlıkları (skill adı değil)
- Apple HIG materials: https://developer.apple.com/design/human-interface-guidelines/materials ; color: https://developer.apple.com/design/human-interface-guidelines/color ; https://developer.apple.com/design/human-interface-guidelines/ .
- Native iOS tabs: https://docs.expo.dev/router/advanced/native-tabs/ ; iOS gerçek Glass: https://docs.expo.dev/versions/latest/sdk/glass-effect/ . API ve availability gerçek SDK ile doğrulanır.
- Android AGSL: https://developer.android.com/develop/ui/views/graphics/agsl/using-agsl ; RuntimeShader: https://developer.android.com/reference/android/graphics/RuntimeShader .
- Reanimated: https://docs.swmansion.com/react-native-reanimated/ ; Gesture Handler: https://docs.swmansion.com/react-native-gesture-handler/ .
- SQLite: https://docs.expo.dev/versions/latest/sdk/sqlite/ ; SecureStore: https://docs.expo.dev/versions/latest/sdk/securestore/ .
- Supabase Auth/RLS: https://supabase.com/docs/guides/auth ; https://supabase.com/docs/guides/database/postgres/row-level-security ; https://supabase.com/docs/guides/storage/security/access-control .
- API contracts: `api-and-interface-design` varsa kullan; yoksa B/D kontrat kuralları. React Native accessibility https://reactnative.dev/docs/accessibility ; WCAG 2.2 https://www.w3.org/TR/WCAG22/ .

## 4. Faz/skill eşlemesi (aynı anda en fazla 3–5 ilgili skill)
| Paket | İlk okunacak | Gerekirse |
|---|---|---|
| P00 Bootstrap | expo-project-structure, expo-router, expo-dev-client | expo-upgrade, verification-before-completion |
| P00 Reference | figma-design-to-code, design-review, apple-design | skill-source-audit |
| F1 Design foundation | expo-native-ui, expo-design-system, design-review, apple-design | expo-ui, a11y-debugging |
| F2 Navbar/native | expo-router, expo-module, expo-animation, animation-performance | expo-native-ui, systematic-debugging, HIG/AGSL docs |
| F3 Discover/course | figma-design-to-code, expo-native-ui, design-review | expo-data-fetching, expo-animation |
| F4 Learning/quiz | expo-native-ui, expo-animation, test-driven-development | a11y-debugging, animation-performance |
| F5 Personal/auth | expo-router, expo-native-ui, design-review | expo-animation, a11y-debugging |
| B1 Auth/catalog | expo-data-fetching, test-driven-development | systematic-debugging, security-review |
| B2 Learning/quiz | test-driven-development, api-and-interface-design (varsa), systematic-debugging | supabase-postgres-best-practices |
| B3 Personal | expo-data-fetching, test-driven-development | security-review |
| B4 Integration | verification-before-completion, systematic-debugging | security-review |
| D1–D2 | supabase-postgres-best-practices, test-driven-development | security-review |
| D3 Offline | expo-data-fetching, test-driven-development, SQLite docs | systematic-debugging |
| D4 DB QA | verification-before-completion, supabase-postgres-best-practices | security-review |
| QA/build | verification-before-completion, expo-dev-client, android-cli (varsa) | a11y-debugging, systematic-debugging |

## 5. Kurulum ve kullanım kanıtı
Neon bir kez `docs/contracts/skills-inventory.md` oluşturur: skill adı | gerçek SKILL.md path | kaynak/commit/version | lisans | yerel varlık | uygun paket | okunacak referans. Her worker tesliminde yalnız gerçekten okunan skill yolu ve etkili uygulama örneği; bir kere keşfedilmiş katalog tekrar araştırılmaz. Belirli skill scripti ekstra izin istiyorsa dur; görev için resmi docs ile devam edilebiliyorsa devam. Kredi verimsizliği: her worker'a tüm repo, bütün master dosyaları veya tüm skills verilmez. Büyük paket başına tek görev brief'i; TDD ve review paketin kendi kontrol adımlarıdır, ayrı onlarca mikro ajan değil.
