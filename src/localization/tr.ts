export const TR_STRINGS = {
  common: {
    continue: 'Devam et',
    retry: 'Tekrar dene',
    saved: 'Kaydedildi',
    storedOnDevice: 'Cihazda saklandı',
    syncPending: 'Senkronizasyon bekliyor',
    storedSyncPending: 'Cihazda saklandı · Senkronizasyon bekliyor',
    offlineBanner: 'Çevrimdışı mod — önbellekteki içerikler gösteriliyor',
    cancel: 'Vazgeç',
    confirm: 'Onayla',
    close: 'Kapat',
    back: 'Geri',
    clear: 'Temizle',
    search: 'Ara',
    loading: 'Yükleniyor',
    errorTitle: 'Bir hata oluştu',
    errorFallback: 'Beklenmeyen bir hata oluştu.',
    emptyTitle: 'Henüz içerik yok',
    showPassword: 'Parolayı göster',
    hidePassword: 'Parolayı gizle',
    bookmarkAdd: 'Kaydet',
    bookmarkRemove: 'Kayıttan kaldır',
  },
  learning: {
    start: 'Başla',
    resume: 'Devam et',
    completed: 'Tamamlandı',
    locked: 'Kilitli',
    inProgress: 'Devam ediyor',
    exploreCourses: 'Kursları Keşfet',
    progressPercent: (percent: number) => `%${Math.round(percent)}`,
    modulesCount: (count: number) => `${count} modül`,
    lessonsCount: (count: number) => `${count} ders`,
    durationMinutes: (minutes: number) => {
      if (!Number.isFinite(minutes) || minutes <= 0) return '—';
      const total = Math.round(minutes);
      const hours = Math.floor(total / 60);
      const rest = total % 60;
      if (hours === 0) return `${rest} dk`;
      return rest === 0 ? `${hours} sa` : `${hours} sa ${rest} dk`;
    },
  },
  shell: {
    appName: 'Beün Academy',
    notFoundTitle: 'Sayfa Bulunamadı',
    notFoundMessage: 'Bağlantı eski olabilir veya sayfa taşınmış olabilir.',
    backHome: 'Ana sayfaya dön',
    authChecking: 'Oturum kontrol ediliyor…',
    unauthenticatedTitle: 'Oturum açılmadı',
    unauthenticatedSubtitle: 'Devam etmek için kurumsal hesabınızla oturum açın.',
    authenticatedReady: 'Oturum doğrulandı',
    devGalleryTitle: 'Bileşen Galerisi (DEV)',
  },
} as const;
