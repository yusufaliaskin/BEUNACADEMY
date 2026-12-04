-- V11.9 additive data: two published learning paths built from the live course catalog.
-- Re-runnable; existing path rows and any later admin edits are preserved.
begin;

insert into public.learning_paths (
  id, slug, title, subtitle, description, level, published, position,
  estimated_minutes, purpose, audience, prerequisites_json, skills_json, next_steps
)
values
  (
    'path-beun-cybersecurity-foundations',
    'siber-guvenlik-temelleri',
    'Siber Güvenlik Temelleri',
    'Ağdan sisteme güvenli bir başlangıç',
    'Siber güvenliğin temel kavramlarını öğrenin, Linux sistem yönetimini uygulayın ve ağ güvenliğiyle bütünleştirin.',
    'beginner',
    true,
    1,
    980,
    'Güvenlik odaklı kariyer için ağ, Linux ve siber güvenlik temellerini sıralı biçimde kazanmak.',
    'Bilgi teknolojilerine yeni başlayan ve güvenlik alanına yönelmek isteyen öğrenciler.',
    '[]'::jsonb,
    '["Tehdit modelleme", "Linux güvenliği", "Ağ protokolleri", "Erişim kontrolü"]'::jsonb,
    'Sızma testi ve olay müdahalesi konularına devam edin.'
  ),
  (
    'path-beun-systems-networks',
    'sistem-ve-ag-yonetimi',
    'Sistem ve Ağ Yönetimi',
    'Linux sunucularından ağ altyapısına',
    'Linux sistem yönetimi becerilerini gerçek ağ yapılandırma ve yönetim uygulamalarıyla birleştirin.',
    'beginner',
    true,
    2,
    650,
    'Linux tabanlı sistemleri yönetmek ve kurumsal ağları yapılandırmak.',
    'Sistem yöneticiliği ve ağ operasyonları alanında ilerlemek isteyen öğrenciler.',
    '[]'::jsonb,
    '["Linux yönetimi", "Ağ yapılandırması", "Güvenli erişim", "Sorun giderme"]'::jsonb,
    'Bulut altyapısı ve ağ güvenliği uzmanlığına geçin.'
  )
on conflict (id) do nothing;

insert into public.learning_path_courses (path_id, course_id, position)
values
  ('path-beun-cybersecurity-foundations', 'course-beun-cybersec-101', 1),
  ('path-beun-cybersecurity-foundations', 'course-beun-linux-101', 2),
  ('path-beun-cybersecurity-foundations', 'course-beun-network-101', 3),
  ('path-beun-systems-networks', 'course-beun-linux-101', 1),
  ('path-beun-systems-networks', 'course-beun-network-101', 2)
on conflict (path_id, course_id) do nothing;

commit;
