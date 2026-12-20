import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useTheme } from '@/providers/ThemeProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  SafeKeyboardContainer,
  Screen,
  SearchField,
  Segment,
  Skeleton,
  Text,
  TextField,
  type BadgeTone,
} from '@/design-system/primitives';
import {
  listAllSupportRequests,
  listSupportStudentNames,
  updateSupportRequest,
  type SupportCategory,
  type SupportRequest,
  type SupportStatus,
} from '@/features/support/data/supportRepository';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioHorizontalTabs,
  StudioStatusBanner,
  type StudioHorizontalTabOption,
} from '@/features/studio/ui/StudioPrimitives';

const CATEGORY_OPTIONS: readonly { value: SupportCategory; label: string }[] = [
  { value: 'technical', label: 'Teknik sorun' },
  { value: 'feature', label: 'Özellik önerisi' },
  { value: 'account', label: 'Hesap' },
  { value: 'content', label: 'İçerik' },
  { value: 'other', label: 'Diğer' },
];

const STATUS_OPTIONS: readonly { value: SupportStatus; label: string }[] = [
  { value: 'open', label: 'Açık' },
  { value: 'in_review', label: 'İncelemede' },
  { value: 'answered', label: 'Yanıtlandı' },
  { value: 'resolved', label: 'Çözüldü' },
  { value: 'closed', label: 'Kapatıldı' },
];

type StatusFilter = 'all' | SupportStatus;
type CategoryFilter = 'all' | SupportCategory;
type SortOrder = 'newest' | 'oldest';

function statusBadgeTone(status: SupportStatus): BadgeTone {
  switch (status) {
    case 'open':
      return 'warning';
    case 'in_review':
      return 'info';
    case 'answered':
      return 'accent';
    case 'resolved':
      return 'success';
    case 'closed':
    default:
      return 'neutral';
  }
}

function statusLabel(status: string): string {
  return status === 'in_progress' ? 'İşleniyor' : STATUS_OPTIONS.find((item) => item.value === status)?.label ?? 'Durum bilinmiyor';
}

function categoryLabel(category: SupportCategory): string {
  return CATEGORY_OPTIONS.find((item) => item.value === category)?.label ?? category;
}

export function StudioSupportScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isNarrow } = useWindowSizeClass();
  const { session } = useAuthGate();

  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [search, setSearch] = useState('');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);

  const [selected, setSelected] = useState<SupportRequest | null>(null);
  const [responseDraft, setResponseDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<SupportRequest | null>(null);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listAllSupportRequests();
      setRequests(items);
      setStudentNames(await listSupportStudentNames(items.map((item) => item.userId)));
      setError(null);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
      setError('Talepler yüklenemedi. Yönetici yetkinizi doğrulayın.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const items = await listAllSupportRequests();
        if (active) setRequests(items);
        if (active) setStudentNames(await listSupportStudentNames(items.map((item) => item.userId)));
      } catch {
        if (active) { setLoadFailed(true); setError('Talepler yüklenemedi. Yönetici yetkinizi doğrulayın.'); }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<SupportStatus, number> = {
      open: 0,
      in_review: 0,
      answered: 0,
      resolved: 0,
      closed: 0,
    };
    for (const item of requests) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
    }
    return counts;
  }, [requests]);

  const statusTabOptions = useMemo<readonly StudioHorizontalTabOption<StatusFilter>[]>(
    () => [
      { value: 'all', label: 'Tümü', count: requests.length, testID: 'support-status-all' },
      ...STATUS_OPTIONS.map((option) => ({
        value: option.value as StatusFilter,
        label: option.label,
        count: statusCounts[option.value],
        testID: `support-status-${option.value}`,
      })),
    ],
    [requests.length, statusCounts],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('tr-TR');
    return requests
      .filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (!needle) return true;
        return (
          item.subject.toLocaleLowerCase('tr-TR').includes(needle)
          || item.description.toLocaleLowerCase('tr-TR').includes(needle)
          || item.id.toLocaleLowerCase('tr-TR').includes(needle)
          || (studentNames[item.userId] ?? '').toLocaleLowerCase('tr-TR').includes(needle)
        );
      })
      .sort((a, b) =>
        sortOrder === 'newest'
          ? b.createdAt.localeCompare(a.createdAt)
          : a.createdAt.localeCompare(b.createdAt),
      );
  }, [requests, statusFilter, categoryFilter, search, studentNames, sortOrder]);

  const activeAdvancedFilterCount =
    (categoryFilter !== 'all' ? 1 : 0) + (sortOrder !== 'newest' ? 1 : 0);
  const hasAnyFilter =
    statusFilter !== 'all' || activeAdvancedFilterCount > 0 || search.trim().length > 0;

  const resetFilters = () => {
    setStatusFilter('all');
    setCategoryFilter('all');
    setSortOrder('newest');
    setSearch('');
  };

  const openRequest = (item: SupportRequest) => {
    setSelected(item);
    setResponseDraft(item.adminResponse ?? '');
    setFeedback(null);
  };

  const save = async (target: SupportRequest, status?: SupportStatus) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await updateSupportRequest(target.id, {
        ...(status ? { status } : {}),
        adminResponse: responseDraft.trim() ? responseDraft.trim() : null,
      });
      setSelected(null);
      setFeedback(
        status
          ? `Talep #${target.id.slice(0, 8).toUpperCase()} "${statusLabel(status)}" olarak güncellendi.`
          : 'Talep yanıtı kaydedildi.',
      );
      await load();
    } catch {
      setError('Talep güncellenemedi.');
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="Destek Yönetimi" showBack onBack={() => safeBack(router, '/studio')} />
        <ErrorState message="Yönetici oturumu gerekli." />
      </Screen>
    );
  }

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="admin-support-screen">
      <Header
        title="Destek Yönetimi"
        showBack
        onBack={() => safeBack(router, '/studio')}
      />

      <SearchField
        value={search}
        onChangeText={setSearch}
        onClear={() => setSearch('')}
        placeholder="Konu, açıklama veya kullanıcı ara"
        accessibilityLabel="Destek taleplerinde ara"
        testID="admin-support-search"
      />

      {/* Compact single-row Status strip + Filter BottomSheet trigger (replaces 5-row 13-button wall) */}
      <View style={styles.filterSection}>
        <View style={styles.toolbarRow}>
          <View style={styles.toolbarMeta}>
            <Text variant="label" tone="secondary">
              Durum
            </Text>
            <Badge label={`${filtered.length} talep`} tone="neutral" />
          </View>
          <View style={styles.toolbarControls}>
            <Chip
              label={
                activeAdvancedFilterCount > 0
                  ? `Filtrele (${activeAdvancedFilterCount})`
                  : 'Filtrele'
              }
              leadingIcon="options-outline"
              selected={activeAdvancedFilterCount > 0}
              onPress={() => setFilterSheetVisible(true)}
              testID="admin-support-filter-trigger"
            />
          </View>
        </View>

        <StudioHorizontalTabs
          options={statusTabOptions}
          value={statusFilter}
          onChange={setStatusFilter}
          accessibilityLabel="Destek talebi durum filtresi"
          testID="admin-support-status-tabs"
        />

        {activeAdvancedFilterCount > 0 ? (
          <View style={styles.activeFiltersRow}>
            {categoryFilter !== 'all' ? (
              <Chip
                label={`Kategori: ${categoryLabel(categoryFilter)}`}
                leadingIcon="close-circle-outline"
                selected
                onPress={() => setCategoryFilter('all')}
                testID="admin-support-active-category"
              />
            ) : null}
            {sortOrder !== 'newest' ? (
              <Chip
                label="Sıralama: En eski"
                leadingIcon="close-circle-outline"
                selected
                onPress={() => setSortOrder('newest')}
                testID="admin-support-active-sort"
              />
            ) : null}
          </View>
        ) : null}
      </View>

      {error && !loadFailed ? <StudioStatusBanner message={error} tone="danger" /> : null}
      {feedback ? <StudioStatusBanner message={feedback} tone="success" /> : null}

      {loading ? (
        <View style={styles.listStack}>
          {[0, 1, 2].map((index) => (
            <Card key={index} style={styles.card}>
              <Skeleton height={20} width="65%" />
              <Skeleton height={16} width="90%" />
              <Skeleton height={44} width="100%" />
            </Card>
          ))}
        </View>
      ) : loadFailed ? (
        <ErrorState message={error ?? 'Talepler yüklenemedi.'} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="chatbubbles-outline"
          title="Filtreye uyan talep yok"
          description={
            hasAnyFilter
              ? 'Seçili arama veya filtre ölçütlerine uygun destek talebi bulunamadı.'
              : 'Henüz gönderilmiş destek talebi bulunmuyor.'
          }
          actionLabel={hasAnyFilter ? 'Filtreleri Temizle' : undefined}
          onAction={hasAnyFilter ? resetFilters : undefined}
        />
      ) : (
        <View style={styles.listStack}>
          {filtered.map((item) => {
            const isExpanded = selected?.id === item.id;
            const ticketCode = `#${item.id.slice(0, 8).toUpperCase()}`;
            const studentName = studentNames[item.userId] ?? item.userId.slice(0, 8);
            const timestamp = item.createdAt.slice(0, 16).replace('T', ' ');

            return (
              <Card
                key={item.id}
                style={styles.card}
                testID={`admin-support-request-${item.id}`}
              >
                <View style={styles.ticketHeader}>
                  <Text
                    variant="cardTitle"
                    style={styles.ticketSubject}
                  >
                    {item.subject}
                  </Text>
                  <Badge
                    label={statusLabel(item.status)}
                    tone={statusBadgeTone(item.status)}
                  />
                </View>

                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Icon name="pricetag-outline" size={14} tone="muted" />
                    <Text variant="caption" tone="secondary" tabular>
                      Talep No: {ticketCode}
                    </Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Icon name="person-outline" size={14} tone="muted" />
                    <Text variant="caption" tone="secondary">
                      Kullanıcı: {studentName}
                    </Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Icon name="folder-outline" size={14} tone="muted" />
                    <Text variant="caption" tone="secondary">
                      {categoryLabel(item.category)}
                    </Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Icon name="time-outline" size={14} tone="muted" />
                    <Text variant="caption" tone="muted" tabular>
                      {timestamp}
                    </Text>
                  </View>
                </View>

                {!isExpanded && item.adminResponse ? (
                  <View
                    style={[
                      styles.responsePreview,
                      {
                        backgroundColor: colors.surfaceMuted,
                        borderColor: colors.border.subtle,
                        borderRadius: RADIUS.md,
                      },
                    ]}
                  >
                    <Text variant="caption" tone="muted">
                      Son yönetici yanıtı
                    </Text>
                    <Text variant="bodySmall" tone="secondary" numberOfLines={2}>
                      {item.adminResponse}
                    </Text>
                  </View>
                ) : null}

                {isExpanded ? (
                  <View style={styles.expandedSection}>
                    <Divider />
                    <View
                      style={[
                        styles.descriptionBox,
                        {
                          backgroundColor: colors.surfaceMuted,
                          borderColor: colors.border.subtle,
                          borderRadius: RADIUS.md,
                        },
                      ]}
                    >
                      <Text variant="caption" tone="muted">
                        Kullanıcı mesajı
                      </Text>
                      <Text variant="bodySmall" tone="primary">
                        {item.description}
                      </Text>
                    </View>

                    <TextField
                      label="Destek yanıtı"
                      placeholder="Kullanıcıya iletilecek yanıtı yazın…"
                      value={responseDraft}
                      onChangeText={setResponseDraft}
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                      inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
                      reserveMessageSpace
                    />

                    <View style={styles.actionStack}>
                      <Button
                        label="Yanıtla ve Gönder"
                        variant="primary"
                        size="md"
                        leadingIcon="send-outline"
                        fullWidth
                        loading={busy}
                        onPress={() => void save(item, 'answered')}
                      />
                      <View
                        style={[
                          styles.secondaryActions,
                          isNarrow ? styles.secondaryActionsCompact : null,
                        ]}
                      >
                        <Button
                          label="İncelemede"
                          variant="secondary"
                          size="md"
                          disabled={busy}
                          onPress={() => void save(item, 'in_review')}
                          style={styles.flexAction}
                        />
                        <Button
                          label="Çözüldü"
                          variant="secondary"
                          size="md"
                          disabled={busy}
                          onPress={() => void save(item, 'resolved')}
                          style={styles.flexAction}
                        />
                        <Button
                          label="Talebi kapat"
                          variant="danger"
                          size="md"
                          disabled={busy}
                          onPress={() => setConfirmCloseTarget(item)}
                          style={styles.flexAction}
                        />
                      </View>
                      <Button
                        label="Vazgeç"
                        variant="ghost"
                        size="md"
                        fullWidth
                        disabled={busy}
                        onPress={() => setSelected(null)}
                      />
                    </View>
                  </View>
                ) : (
                  <Button
                    label="İncele ve Yanıtla"
                    variant="secondary"
                    size="md"
                    leadingIcon="chatbubble-ellipses-outline"
                    fullWidth
                    onPress={() => openRequest(item)}
                    testID={`support-review-${item.id}`}
                  />
                )}
              </Card>
            );
          })}
        </View>
      )}

      <BottomSheet
        visible={filterSheetVisible}
        title="Talepleri Filtrele ve Sırala"
        onClose={() => setFilterSheetVisible(false)}
      >
        <View style={styles.sheetContent}>
          <View style={styles.sheetGroup}>
            <Text variant="label">Sıralama</Text>
            <Segment
              options={[
                { value: 'newest', label: 'En yeni' },
                { value: 'oldest', label: 'En eski' },
              ]}
              value={sortOrder}
              onChange={(next) => setSortOrder(next as SortOrder)}
              testID="admin-support-sort-segment"
            />
          </View>

          <View style={styles.sheetGroup}>
            <Text variant="label">Kategori</Text>
            <View style={styles.sheetChipGrid}>
              <Chip
                label="Tüm kategoriler"
                selected={categoryFilter === 'all'}
                onPress={() => setCategoryFilter('all')}
                testID="admin-support-category-all"
              />
              {CATEGORY_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={categoryFilter === option.value}
                  onPress={() => setCategoryFilter(option.value)}
                  testID={`admin-support-category-${option.value}`}
                />
              ))}
            </View>
          </View>

          <View style={styles.sheetGroup}>
            <Text variant="label">Durum</Text>
            <View style={styles.sheetChipGrid}>
              <Chip
                label="Tümü"
                selected={statusFilter === 'all'}
                onPress={() => setStatusFilter('all')}
              />
              {STATUS_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={statusFilter === option.value}
                  onPress={() => setStatusFilter(option.value)}
                />
              ))}
            </View>
          </View>

          <View style={styles.sheetFooter}>
            <Button
              label="Sıfırla"
              variant="ghost"
              size="md"
              onPress={resetFilters}
              style={styles.flexAction}
            />
            <Button
              label={`Sonuçları Gör (${filtered.length})`}
              variant="primary"
              size="md"
              onPress={() => setFilterSheetVisible(false)}
              style={styles.flexAction}
            />
          </View>
        </View>
      </BottomSheet>

      <Dialog
        visible={confirmCloseTarget !== null}
        title="Talebi Kapat"
        message={
          confirmCloseTarget
            ? `"${confirmCloseTarget.subject}" talebi kapatılacak ve yanıt kaydı güncellenecek. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Talebi Kapat"
        destructive
        onConfirm={() => {
          const target = confirmCloseTarget;
          setConfirmCloseTarget(null);
          if (target) void save(target, 'closed');
        }}
        onCancel={() => setConfirmCloseTarget(null)}
      />
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  filterSection: {
    gap: SPACING.sm,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  toolbarMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  toolbarControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  activeFiltersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  listStack: {
    gap: SPACING.md,
  },
  card: {
    gap: SPACING.sm,
  },
  ticketHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  ticketSubject: {
    flex: 1,
    minWidth: 0,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    maxWidth: '100%',
  },
  responsePreview: {
    padding: SPACING.sm,
    borderWidth: BORDER_WIDTH.hairline,
    gap: 2,
  },
  expandedSection: {
    gap: SPACING.md,
    paddingTop: SPACING.xs,
  },
  descriptionBox: {
    padding: SPACING.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.xs,
  },
  actionStack: {
    gap: SPACING.sm,
  },
  secondaryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  secondaryActionsCompact: {
    flexDirection: 'column',
  },
  flexAction: {
    flex: 1,
    minWidth: 100,
  },
  sheetContent: {
    gap: SPACING.lg,
  },
  sheetGroup: {
    gap: SPACING.sm,
  },
  sheetChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
});
