import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import type { UpdateCandidate } from '../data/githubReleaseRepository';
import { fetchLatestStableRelease } from '../data/githubReleaseRepository';
import { classifyReleaseAvailability, resolveInstalledVersion } from '../domain/installedVersion';
import { classifyApkUpdateError, describeApkUpdateError } from '../domain/updateErrors';
import { evaluateUpdateGate, isSigningCertificateTrusted } from '../domain/releaseManifest';
import { openApkInstaller, startApkDownload } from '../services/apkUpdateService';
import { inspectApkBeforeInstall, verifyApkFileBeforeInstall } from '../../../../modules/beun-apk-inspector/src';
import { readUpdatePreferences, writeUpdatePreferences } from '../services/updateStorage';
import { isInAppApkUpdateSupported, UPDATE_PREVIEW_ALLOWED } from '@/config/distribution';

export type UpdatePhase =
  | 'IDLE'
  | 'CHECKING'
  | 'UP_TO_DATE'
  | 'UPDATE_AVAILABLE'
  | 'DEFERRED'
  | 'DOWNLOADING'
  | 'VERIFYING'
  | 'READY_TO_INSTALL'
  | 'INSTALL_PERMISSION_REQUIRED'
  | 'INSTALLING'
  | 'CANCELLED'
  | 'ERROR';

export interface UpdateProgress {
  readonly received: number;
  readonly total: number;
  readonly percent: number;
}

interface UpdateContextValue {
  readonly phase: UpdatePhase;
  readonly candidate: UpdateCandidate | null;
  readonly error: string | null;
  readonly progress: UpdateProgress | null;
  readonly currentVersionName: string;
  readonly currentVersionCode: number | null;
  readonly lastCheckedAt: number | null;
  readonly modalVisible: boolean;
  readonly hasPendingUpdate: boolean;
  /** True when the installed build is below the published minimum supported versionCode. */
  readonly isMandatory: boolean;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  dismissUpdate: () => void;
  openModal: () => void;
  closeModal: () => void;
  downloadUpdate: () => Promise<void>;
  cancelDownload: () => Promise<void>;
  installUpdate: () => Promise<void>;
}

const UpdateContext = createContext<UpdateContextValue | null>(null);

const PRODUCTION_PACKAGE = 'dev.beun.academy';
const AUTO_CHECK_DELAY_MS = 1800;
const CHECK_CACHE_MS = 6 * 60 * 60 * 1000;
const PREVIEW_MODE = UPDATE_PREVIEW_ALLOWED && process.env.EXPO_PUBLIC_UPDATE_PREVIEW === '1';

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const applicationId = Application.applicationId ?? '';
  const installed = resolveInstalledVersion(Platform.OS, Application.nativeApplicationVersion, Application.nativeBuildVersion,
    Constants.expoConfig?.version ?? null, Constants.expoConfig?.android?.versionCode ?? null);
  const currentVersionName = installed.name ?? 'Bilinmiyor';
  const currentVersionCode = installed.code;
  // Google Play builds never self-update: the store owns updates and the manifest
  // must not carry REQUEST_INSTALL_PACKAGES.
  const channelSupportsApkUpdates = isInAppApkUpdateSupported();
  const isSupported = Platform.OS === 'android' && applicationId === PRODUCTION_PACKAGE && channelSupportsApkUpdates;

  const [phase, setPhase] = useState<UpdatePhase>('IDLE');
  const [candidate, setCandidate] = useState<UpdateCandidate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [deferredVersionCode, setDeferredVersionCode] = useState<number | null>(null);
  const [isMandatory, setIsMandatory] = useState(false);
  const controllerRef = useRef<{ cancel(): Promise<void> } | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    void readUpdatePreferences().then((prefs) => {
      setLastCheckedAt(prefs.lastCheckedAt);
      setDeferredVersionCode(prefs.deferredVersionCode);
    });
  }, []);

  const checkForUpdates = useCallback(async (manual = false) => {
    if (busyRef.current) return;
    if (currentVersionCode === null || installed.name === null) {
      if (manual) {
        setError('Yüklü uygulama sürümü doğrulanamadı.');
        setPhase('ERROR');
      }
      return;
    }
    if (PREVIEW_MODE) {
      const checkedAt = Date.now();
      setLastCheckedAt(checkedAt);
      setCandidate({
        manifest: {
          versionName: `${currentVersionName.split('.')[0]}.${currentVersionName.split('.')[1]}.99`,
          versionCode: currentVersionCode + 1,
          packageName: applicationId || 'dev.beun.academy',
          channel: 'stable',
          apkFileName: 'BEUN-Academy-v1.1.99.apk',
          sha256: '0'.repeat(64),
          sizeBytes: 37_600_000,
          minSdk: 24,
          targetSdk: 36,
          minimumSupportedVersionCode: Math.max(1, currentVersionCode - 1),
          supportedAbis: ['arm64-v8a'],
          publishedAt: new Date().toISOString(),
          releaseNotes: ['Geliştirme önizlemesi: güncelleme akışı test verisi', 'Yerel fixture — gerçek sürüm değildir'],
        },
        apkUrl: 'https://github.com/yusufaliaskin/BEUNACADEMY/releases/download/preview/BEUN-Academy-v1.1.99.apk',
        releaseTag: 'preview',
        releaseUrl: 'https://github.com/yusufaliaskin/BEUNACADEMY/releases',
      });
      setPhase('UPDATE_AVAILABLE');
      setModalVisible(true);
      return;
    }
    if (!isSupported) {
      if (manual) {
        setError(
          channelSupportsApkUpdates
            ? 'Güncelleme kontrolü yalnızca üretim (imzalı) uygulamada kullanılabilir.'
            : 'Güncellemeler bu sürümde mağaza üzerinden yönetilir.',
        );
        setPhase('ERROR');
      }
      return;
    }
    busyRef.current = true;
    setError(null);
    setPhase('CHECKING');
    try {
      const result = await fetchLatestStableRelease();
      const checkedAt = Date.now();
      setLastCheckedAt(checkedAt);
      void writeUpdatePreferences({ lastCheckedAt: checkedAt });
      if (result.kind === 'no-release') {
        setCandidate(null);
        setIsMandatory(false);
        setError('Yayınlanmış kararlı sürüm bulunamadı.');
        setPhase('ERROR');
        return;
      }
      if (result.kind === 'error') {
        setError(result.message);
        setPhase('ERROR');
        return;
      }
      const next = result.candidate;
      // The schema accepts internal-test manifests so QA releases stay inspectable; only the exact
      // package on the stable channel may ever be offered for installation here.
      const availability = classifyReleaseAvailability(next.manifest, applicationId, currentVersionCode);
      if (availability === 'unavailable') {
        setCandidate(null);
        setIsMandatory(false);
        setError('Uyumlu bir kararlı sürüm doğrulanamadı.');
        setPhase('ERROR');
        return;
      }
      const gate = evaluateUpdateGate(next.manifest, currentVersionCode);
      if (availability === 'current' || !gate.updateAvailable) {
        setCandidate(null);
        setIsMandatory(false);
        setPhase('UP_TO_DATE');
        return;
      }
      setCandidate(next);
      setIsMandatory(gate.mandatory);
      // A below-the-floor build must not be postponeable.
      const deferred = !gate.mandatory && deferredVersionCode === next.manifest.versionCode;
      setPhase(deferred && !manual ? 'DEFERRED' : 'UPDATE_AVAILABLE');
      setModalVisible(!deferred || manual || gate.mandatory);
    } finally {
      busyRef.current = false;
    }
  }, [applicationId, channelSupportsApkUpdates, currentVersionCode, currentVersionName, installed.name, deferredVersionCode, isSupported]);

  useEffect(() => {
    if (!isSupported && !PREVIEW_MODE) return;
    if (lastCheckedAt && Date.now() - lastCheckedAt < CHECK_CACHE_MS) return;
    const timer = setTimeout(() => void checkForUpdates(false), AUTO_CHECK_DELAY_MS);
    return () => clearTimeout(timer);
    // lastCheckedAt only gates the first scheduling decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSupported]);

  const dismissUpdate = useCallback(() => {
    if (isMandatory) return;
    setModalVisible(false);
    if (candidate) {
      setDeferredVersionCode(candidate.manifest.versionCode);
      void writeUpdatePreferences({ deferredVersionCode: candidate.manifest.versionCode });
      setPhase('DEFERRED');
    }
  }, [candidate, isMandatory]);

  const downloadUpdate = useCallback(async () => {
    if (!candidate || phase === 'DOWNLOADING' || phase === 'VERIFYING') return;
    setError(null);
    setProgress({ received: 0, total: candidate.manifest.sizeBytes, percent: 0 });
    setPhase('DOWNLOADING');
    if (PREVIEW_MODE && typeof window !== 'undefined') {
      const scenario = new URLSearchParams(window.location.search).get('updateScenario');
      if (scenario) {
        const total = candidate.manifest.sizeBytes;
        const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
        setProgress({ received: Math.round(total * 0.18), total, percent: 18 });
        await wait(1200);
        setProgress({ received: Math.round(total * 0.64), total, percent: 64 });
        await wait(1200);
        setProgress({ received: total, total, percent: 100 });
        setPhase('VERIFYING');
        await wait(1400);
        if (scenario === 'error') {
          setError('İndirilen dosyanın SHA-256 özeti doğrulanamadı. Kurulum engellendi.');
          setPhase('ERROR');
        } else {
          setPhase('READY_TO_INSTALL');
        }
        return;
      }
    }
    const controller = startApkDownload(candidate, (received, total) => {
      const safeTotal = total > 0 ? total : candidate.manifest.sizeBytes;
      setProgress({ received, total: safeTotal, percent: Math.min(100, Math.round((received / safeTotal) * 100)) });
      if (safeTotal > 0 && received >= safeTotal) setPhase('VERIFYING');
    });
    controllerRef.current = controller;
    try {
      await controller.promise;
      setPhase('READY_TO_INSTALL');
    } catch (caught) {
      const code = classifyApkUpdateError(caught, 'DOWNLOAD_FAILED');
      if (code === 'DOWNLOAD_CANCELLED') {
        setPhase('CANCELLED');
        return;
      }
      setError(describeApkUpdateError(code === 'INSTALL_FAILED' ? 'DOWNLOAD_FAILED' : code));
      setPhase('ERROR');
    } finally {
      controllerRef.current = null;
    }
  }, [candidate, phase]);

  const cancelDownload = useCallback(async () => {
    await controllerRef.current?.cancel();
    controllerRef.current = null;
    setProgress(null);
    setPhase('CANCELLED');
  }, []);

  const installUpdate = useCallback(async () => {
    if (!candidate) return;
    setPhase('INSTALLING');
    setError(null);
    try {
      const file = new File(Paths.cache, 'updates', candidate.manifest.apkFileName);
      setPhase('VERIFYING');
      const inspection = await inspectApkBeforeInstall({
        apkPath: file.uri,
        expectedPackage: candidate.manifest.packageName,
        expectedVersionCode: candidate.manifest.versionCode,
        minSdk: candidate.manifest.minSdk,
        abis: candidate.manifest.supportedAbis,
      });
      const rejection = !isSigningCertificateTrusted(candidate.manifest, inspection.certificateSha256)
        ? 'İndirilen APK yayımlanan imza sertifikasıyla uyuşmuyor. Kurulum engellendi.'
        : !inspection.signatureMatchesCurrent
        ? 'İndirilen APK mevcut uygulamayla aynı imzaya sahip değil. Kurulum engellendi.'
        : !inspection.packageMatches
          ? 'APK paket kimliği bu uygulamayla uyuşmuyor. Kurulum engellendi.'
          : !inspection.versionMatches
            ? 'APK sürüm kodu yayın manifestiyle uyuşmuyor. Kurulum engellendi.'
            : !inspection.minSdkCompatible
              ? 'APK bu Android sürümüyle uyumlu değil. Kurulum engellendi.'
              : !inspection.abiCompatible
                ? 'APK bu cihaz mimarisiyle uyumlu değil. Kurulum engellendi.'
                : inspection.minSdk !== candidate.manifest.minSdk
                  ? 'APK minSdk değeri manifest ile uyuşmuyor. Kurulum engellendi.'
                  : null;
      if (rejection) {
        setError(rejection);
        setPhase('ERROR');
        return;
      }
      if (!(await verifyApkFileBeforeInstall(file.uri, candidate.manifest.sha256, candidate.manifest.sizeBytes))) {
        setPhase('ERROR');
        setError('APK bütünlüğü doğrulanamadı. Kurulum engellendi.');
        return;
      }
      setPhase('INSTALLING');
      await openApkInstaller(file.uri);
      setPhase('READY_TO_INSTALL');
    } catch (caught) {
      const code = classifyApkUpdateError(caught, 'INSTALL_FAILED');
      // Only a genuine permission signal may ask for the unknown-sources permission.
      setPhase(code === 'INSTALL_PERMISSION_REQUIRED' ? 'INSTALL_PERMISSION_REQUIRED' : 'ERROR');
      setError(describeApkUpdateError(code));
    }
  }, [candidate]);

  const openModal = useCallback(() => setModalVisible(true), []);
  const closeModal = useCallback(() => setModalVisible(false), []);

  const hasPendingUpdate = Boolean(
    candidate && ['UPDATE_AVAILABLE', 'DEFERRED', 'DOWNLOADING', 'VERIFYING', 'READY_TO_INSTALL', 'INSTALL_PERMISSION_REQUIRED', 'INSTALLING', 'CANCELLED', 'ERROR'].includes(phase),
  );

  const value = useMemo<UpdateContextValue>(() => ({
    phase,
    candidate,
    error,
    progress,
    currentVersionName,
    currentVersionCode,
    lastCheckedAt,
    modalVisible,
    hasPendingUpdate,
    isMandatory,
    checkForUpdates,
    dismissUpdate,
    openModal,
    closeModal,
    downloadUpdate,
    cancelDownload,
    installUpdate,
  }), [phase, candidate, error, progress, currentVersionName, currentVersionCode, lastCheckedAt, modalVisible, hasPendingUpdate, isMandatory, checkForUpdates, dismissUpdate, openModal, closeModal, downloadUpdate, cancelDownload, installUpdate]);

  return <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>;
}

export function useAppUpdate(): UpdateContextValue {
  const ctx = useContext(UpdateContext);
  if (!ctx) throw new Error('useAppUpdate must be used inside UpdateProvider');
  return ctx;
}

/** For screens rendered in isolation (tests, previews) where the provider may be absent. */
export function useOptionalAppUpdate(): UpdateContextValue | null {
  return useContext(UpdateContext);
}
