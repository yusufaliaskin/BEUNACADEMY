# Skills Inventory — Beün Academy

Doğrulama Tarihi: 2026-11-26  
Kapsam: Yerel pluginler (`C:\Users\yusuf\.gemini\config\plugins\**`), proje içi beceriler (`c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\**`) ve resmî teknik referanslar (`docs/contracts/platform-technical-references.md`).  
Politika: Her worker yalnızca kendi görev paketine atanan **3–5 hedef beceri/referansı** okur; çalıştırılabilir bilinmeyen scriptler kurulmaz, web/DOM-only veya uydurma beceriler projeye eklenmez.

---

## 1. Tam Beceri ve Referans Envanteri

| Skill Adı | Durum | Gerçek `SKILL.md` veya Referans Path | Kaynak Repo & Commit SHA / Resmî URL | Lisans | İlgili Faz & Worker |
|---|---|---|---|---|---|
| `expo-overview` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-overview\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | P00 (`@bootstrap`) |
| `expo-project-structure` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-project-structure\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | P00 (`@bootstrap`), F1 (`@design-system`) |
| `expo-router` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-router\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | P00 (`@bootstrap`), F2 (`@native-motion`), F5 (`@personal-auth-ui`) |
| `expo-native-ui` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-native-ui\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F1 (`@design-system`), F3 (`@discovery-course`), F4 (`@learning-assessment-ui`), F5 (`@personal-auth-ui`) |
| `expo-ui` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-ui\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F1 (`@design-system`), F2 (`@native-motion`), F5 (`@personal-auth-ui`) |
| `expo-design-system` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-design-system\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F1 (`@design-system`), F3 (`@discovery-course`) |
| `expo-animation` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-animation\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F2 (`@native-motion`), F3 (`@discovery-course`), F4 (`@learning-assessment-ui`), F5 (`@personal-auth-ui`) |
| `expo-module` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-module\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F2 (`@native-motion`) |
| `expo-dev-client` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-dev-client\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | P00 (`@bootstrap`), F2 (`@native-motion`), QA (`@native-build`) |
| `expo-data-fetching` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-data-fetching\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | F3 (`@discovery-course`), B1 (`@auth-catalog`), B3 (`@personal-services`), D3 (`@sqlite-sync`) |
| `expo-upgrade` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-upgrade\SKILL.md` | `expo/skills` @ `6d0506afe7df9334b60ad4b1ceb35969836f01a0` | MIT | P00 (`@bootstrap` — yalnızca sürüm uyuşmazlığında) |
| `api-and-interface-design` | `INSTALLED_PROJECT` | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\api-and-interface-design\SKILL.md` | `addyosmani/agent-skills` @ `e997ac5b9a74eab332d5e9793bb38a38c8cfdd74` | MIT | P00 (`@data-audit`), B2 (`@learning-quiz-engine`), D1 (`@postgres-rls`) |
| `supabase` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\supabase\skills\supabase\SKILL.md` | `supabase/agent-skills` (local plugin v0.1.2) | MIT | P00 (`@data-audit`), B1 (`@auth-catalog`), D1 (`@postgres-rls`) |
| `supabase-postgres-best-practices` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\supabase\skills\supabase-postgres-best-practices\SKILL.md` | `supabase/agent-skills` (local plugin v1.1.1) | MIT | P00 (`@data-audit`), B2 (`@learning-quiz-engine`), D1–D4 |
| `figma-design-to-code` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\figma\skills\figma-design-to-code\SKILL.md` | `figma` local plugin | Commercial / Plugin | P00 (`@reference`), F1 (`@design-system`), F3 (`@discovery-course`) |
| `android-cli` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\android-cli-plugin\skills\SKILL.md` | `android-cli-plugin` local plugin | Google / Plugin | F2 (`@native-motion`), QA (`@native-build`) |
| `a11y-debugging` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\chrome-devtools-plugin\skills\a11y-debugging\SKILL.md` | `chrome-devtools-plugin` local plugin | Google / Plugin | F5 (`@personal-auth-ui`), QA (`@independent-verifier` — Expo Web için) |
| `test-driven-development` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\superpowers\skills\test-driven-development\SKILL.md` | `obra/superpowers` local plugin | MIT | F4, B1–B4, D1–D3 |
| `verification-before-completion` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\superpowers\skills\verification-before-completion\SKILL.md` | `obra/superpowers` local plugin | MIT | P00, B4, D4, QA (`@independent-verifier`, `@native-build`) |
| `systematic-debugging` | `INSTALLED_PLUGIN` | `C:\Users\yusuf\.gemini\config\plugins\superpowers\skills\systematic-debugging\SKILL.md` | `obra/superpowers` local plugin | MIT | Hata/bug durumunda ilgili owner & QA |
| `apple-design` | `OFFICIAL_REFERENCE_ONLY` | `docs/contracts/platform-technical-references.md` (§1, §4) | https://developer.apple.com/design/human-interface-guidelines/ | Apple HIG | P00 (`@reference`), F1 (`@design-system`), F2 (`@native-motion`) |
| `animation-performance` | `OFFICIAL_REFERENCE_ONLY` | `docs/contracts/platform-technical-references.md` (§3) | https://docs.swmansion.com/react-native-reanimated/ | Official Docs | F2 (`@native-motion`), F4 (`@learning-assessment-ui`) |
| `design-review` | `OFFICIAL_REFERENCE_ONLY` | `docs/contracts/platform-technical-references.md` (§1, §4, §5) | `expo-design-system` + `figma-design-to-code` + WCAG 2.2 | — | P00 (`@reference`), F1, F3, F5, QA (`@independent-verifier`) |
| `security-review` | `OFFICIAL_REFERENCE_ONLY` | `docs/master/05_BACKEND.md` & `06_DATABASE.md` | https://supabase.com/docs/guides/database/postgres/row-level-security | Official Docs | P00 (`@data-audit`), B1, B3, B4, D1, D2, D4 |
| `skill-source-audit` | `OFFICIAL_REFERENCE_ONLY` | `docs/master/03_SKILL_KATALOGU.md` & `agy-customizations` | https://antigravity.google/docs/skills | Official Docs | P00 (`@skill-specialist`, `@reference`) |
| `task-execution` | `OFFICIAL_REFERENCE_ONLY` | `docs/master/01_ORKESTRASYON.md` & `12_SWARM_WORKER_PLAYBOOK.md` | Proje orkestrasyon sözleşmesi | — | Tüm Swarm worker'ları (brief ile atanır) |

> Not: `emilkowalski/skills` içindeki `apple-design` ve `animation-performance` web/CSS/DOM odaklı olduğu için projeye kurulmadı; mobil karşılıkları `expo-animation` + `docs/contracts/platform-technical-references.md` üzerinden sağlanır. `eas-*`, `expo-app-clip`, `expo-brownfield`, `expo-dom`, `expo-web-to-native` kapsam dışı bırakıldı.

---

## 2. Faz ve Worker Bazlı Hedef Okuma Listesi (Görev Başına 3–5 Beceri/Referans)

| Faz / Worker | Zorunlu Okunacak Hedef Beceriler ve Referanslar (En Fazla 5) |
|---|---|
| **P00 `@bootstrap`** | 1. `expo-overview` (`SKILL.md`)<br>2. `expo-project-structure` (`SKILL.md`)<br>3. `expo-router` (`SKILL.md`)<br>4. `expo-dev-client` (`SKILL.md`)<br>5. `verification-before-completion` (`SKILL.md`) |
| **P00 `@reference`** | 1. `figma-design-to-code` (`SKILL.md`)<br>2. `expo-design-system` (`SKILL.md`)<br>3. `docs/contracts/platform-technical-references.md` (§1, §4, §5) |
| **P00 `@data-audit`** | 1. `supabase` (`SKILL.md`)<br>2. `supabase-postgres-best-practices` (`SKILL.md`)<br>3. `api-and-interface-design` (`SKILL.md`) |
| **F1 `@design-system`** | 1. `expo-native-ui` (`SKILL.md`)<br>2. `expo-design-system` (`SKILL.md`)<br>3. `figma-design-to-code` (`SKILL.md`)<br>4. `expo-ui` (`SKILL.md`)<br>5. `docs/contracts/platform-technical-references.md` (§1, §4, §5) |
| **F2 `@native-motion`** | 1. `expo-router` (`SKILL.md`)<br>2. `expo-module` (`SKILL.md`)<br>3. `expo-animation` (`SKILL.md`)<br>4. `expo-dev-client` (`SKILL.md`)<br>5. `docs/contracts/platform-technical-references.md` (§1, §2, §3) |
| **F3 `@discovery-course`** | 1. `figma-design-to-code` (`SKILL.md`)<br>2. `expo-native-ui` (`SKILL.md`)<br>3. `expo-design-system` (`SKILL.md`)<br>4. `expo-data-fetching` (`SKILL.md`)<br>5. `expo-animation` (`SKILL.md`) |
| **F4 `@learning-assessment-ui`** | 1. `expo-native-ui` (`SKILL.md`)<br>2. `expo-animation` (`SKILL.md`)<br>3. `test-driven-development` (`SKILL.md`)<br>4. `docs/contracts/platform-technical-references.md` (§3, §4, §5) |
| **F5 `@personal-auth-ui`** | 1. `expo-router` (`SKILL.md`)<br>2. `expo-native-ui` (`SKILL.md`)<br>3. `expo-ui` (`SKILL.md`)<br>4. `expo-animation` (`SKILL.md`)<br>5. `docs/contracts/platform-technical-references.md` (§4, §5) |
| **B1 `@auth-catalog`** | 1. `expo-data-fetching` (`SKILL.md`)<br>2. `supabase` (`SKILL.md`)<br>3. `test-driven-development` (`SKILL.md`)<br>4. `systematic-debugging` (`SKILL.md` — hata halinde) |
| **B2 `@learning-quiz-engine`** | 1. `test-driven-development` (`SKILL.md`)<br>2. `api-and-interface-design` (`SKILL.md`)<br>3. `supabase-postgres-best-practices` (`SKILL.md`)<br>4. `systematic-debugging` (`SKILL.md` — hata halinde) |
| **B3 `@personal-services`** | 1. `expo-data-fetching` (`SKILL.md`)<br>2. `test-driven-development` (`SKILL.md`)<br>3. `api-and-interface-design` (`SKILL.md`) |
| **B4 `@backend-integration`** | 1. `verification-before-completion` (`SKILL.md`)<br>2. `test-driven-development` (`SKILL.md`)<br>3. `systematic-debugging` (`SKILL.md`)<br>4. `supabase` (`SKILL.md`) |
| **D1 `@postgres-rls`** | 1. `supabase-postgres-best-practices` (`SKILL.md`)<br>2. `supabase` (`SKILL.md`)<br>3. `test-driven-development` (`SKILL.md`)<br>4. `api-and-interface-design` (`SKILL.md`) |
| **D2 `@transaction-quiz`** | 1. `supabase-postgres-best-practices` (`SKILL.md`)<br>2. `test-driven-development` (`SKILL.md`)<br>3. `systematic-debugging` (`SKILL.md` — hata halinde) |
| **D3 `@sqlite-sync`** | 1. `expo-data-fetching` (`SKILL.md`)<br>2. `test-driven-development` (`SKILL.md`)<br>3. `systematic-debugging` (`SKILL.md` — hata halinde)<br>4. Resmî Expo SQLite Docs (`https://docs.expo.dev/versions/latest/sdk/sqlite/`) |
| **D4 `@data-integration`** | 1. `supabase-postgres-best-practices` (`SKILL.md`)<br>2. `verification-before-completion` (`SKILL.md`)<br>3. `supabase` (`SKILL.md`) |
| **QA `@independent-verifier`** | 1. `verification-before-completion` (`SKILL.md`)<br>2. `a11y-debugging` (`SKILL.md` — Expo Web)<br>3. `systematic-debugging` (`SKILL.md`)<br>4. `docs/contracts/platform-technical-references.md` (§1–§5) |
| **QA `@native-build`** | 1. `expo-dev-client` (`SKILL.md`)<br>2. `android-cli` (`SKILL.md`)<br>3. `verification-before-completion` (`SKILL.md`)<br>4. `systematic-debugging` (`SKILL.md`) |
