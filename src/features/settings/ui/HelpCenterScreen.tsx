import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { SPACING } from '@/design-system/tokens';
import { Button, Card, Divider, EmptyState, Header, Icon, Screen, SearchField, Text } from '@/design-system/primitives';

const FAQ: { title: string; items: { q: string; a: string }[] }[] = [
  {
    title: 'Hesap ve giriş',
    items: [
      { q: 'Google veya Apple ile nasıl giriş yaparım?', a: 'Giriş ekranındaki Google/Apple butonlarını kullanın. Sağlayıcılar yönetici tarafından etkinleştirilene kadar butonlar devre dışı görünür.' },
      { q: 'Parolamı nasıl değiştiririm?', a: 'Ayarlar > Giriş ve Güvenlik > Parola Değiştir yolunu izleyin; mevcut parolanız doğrulandıktan sonra yeni parolanız kaydedilir.' },
      { q: 'E-postamı değiştirebilir miyim?', a: 'Ayarlar > Giriş ve Güvenlik > E-posta Değiştir ile yeni adrese doğrulama bağlantısı gönderilir; onaylanana kadar eski adres geçerlidir.' },
    ],
  },
  {
    title: 'Kurslar ve dersler',
    items: [
      { q: 'Kursa nasıl kaydolurum?', a: 'Kurs detayındaki Kursa Başla butonuyla kaydolun. Kayıt sonrası kurs Ana Sayfa ve Öğrenimim ekranlarında görünür.' },
      { q: 'Dersler arasında nasıl geçerim?', a: 'Ders okuyucunun altındaki Sonraki Ders / Önceki Ders butonlarını kullanın; modül sonunda sonraki modüle geçilir.' },
      { q: 'İlerlemem nerede saklanır?', a: 'Ders tamamlama ve ilerleme bilgileri Supabase üzerinde hesabınıza bağlı saklanır; farklı cihazlarda aynı hesapla görünür.' },
    ],
  },
  {
    title: 'Quiz, final ve projeler',
    items: [
      { q: 'Quiz cevapları nerede değerlendirilir?', a: 'Değerlendirme sunucu tarafında yapılır; doğru cevaplar sınav öncesinde istemciye gönderilmez.' },
      { q: 'Mini proje ilerlemem kaydedilir mi?', a: 'Mini proje adımları ve kontrol listesi hesabınıza bağlı olarak kaydedilir.' },
    ],
  },
  {
    title: 'Teknik sorunlar',
    items: [
      { q: 'Ders açılmıyor veya yükleniyor kalıyor', a: 'Bağlantınızı kontrol edip Tekrar Dene seçeneğini kullanın. Sorun sürerse ders ekranındaki İçerik Bildir akışıyla bildirin.' },
      { q: 'Uygulama güncellemesini nasıl kontrol ederim?', a: 'Ayarlar > Yazılım Güncelleme ekranından kontrol edebilirsiniz. Güncellemeler GitHub Releases üzerinden imzalı APK olarak dağıtılır.' },
    ],
  },
];

export function HelpCenterScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const normalized = query.trim().toLocaleLowerCase('tr-TR');

  const sections = useMemo(() => {
    if (!normalized) return FAQ;
    return FAQ
      .map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          `${section.title} ${item.q} ${item.a}`.toLocaleLowerCase('tr-TR').includes(normalized),
        ),
      }))
      .filter((section) => section.items.length > 0);
  }, [normalized]);

  return (
    <Screen scroll contentStyle={styles.container} testID="help-center-screen">
      <Header title="Yardım Merkezi" showBack onBack={() => safeBack(router, '/settings')} />
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder="Yardım merkezinde ara"
        testID="help-search"
      />
      {sections.length === 0 ? (
        <EmptyState
          title="Sonuç bulunamadı"
          description="Farklı bir anahtar kelime deneyin veya destek talebi oluşturun."
          icon="search-outline"
        />
      ) : sections.map((section) => (
        <Card key={section.title} style={styles.card}>
          <Text variant="cardTitle">{section.title}</Text>
          {section.items.map((item, idx) => {
            const expanded = openQuestion === item.q;
            return (
              <View key={item.q}>
                {idx > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityLabel={item.q}
                  onPress={() => setOpenQuestion(expanded ? null : item.q)}
                  style={styles.questionRow}
                >
                  <Text variant="label" style={styles.flex1}>{item.q}</Text>
                  <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} tone="muted" />
                </Pressable>
                {expanded ? <Text variant="body" tone="secondary" style={styles.answer}>{item.a}</Text> : null}
              </View>
            );
          })}
        </Card>
      ))}
      <Card style={styles.card}>
        <Text variant="cardTitle">Destek</Text>
        <Text variant="body" tone="secondary">
          Ders içeriğiyle ilgili hataları ders ekranındaki İçerik Bildir akışından iletebilirsiniz.
          Teknik sorun ve özellik önerilerinizi Destek Taleplerim ekranından gönderip durumunu takip edebilirsiniz.
        </Text>
        <Button
          label="Destek Taleplerim"
          variant="secondary"
          size="md"
          fullWidth
          leadingIcon="chatbubble-ellipses-outline"
          onPress={() => router.push('/settings/support' as never)}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.sm },
  questionRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xs },
  answer: { paddingBottom: SPACING.md },
  flex1: { flex: 1 },
});
