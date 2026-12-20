import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UserId } from '@/contracts/models';
import { localeTag, useLanguage } from '@/localization/languageStore';
import { acceptLegalDocuments, clearPendingLegalAcceptance, consumePendingLegalAcceptance, listMyAcceptances, listPublishedLegalDocuments, type LegalAcceptance, type LegalDocument } from '../data/legalRepository';

export function selectTermsDocument(documents: readonly LegalDocument[], locale: string): LegalDocument | undefined {
  const terms = documents.filter((doc) => doc.documentType === 'terms');
  const language = locale.toLowerCase().split(/[-_]/)[0];
  return terms.find((doc) => doc.locale.toLowerCase().split(/[-_]/)[0] === language) ?? terms[0];
}

type LegalScope = { readonly accountId: UserId | null; readonly generation: number };

type LegalError = { readonly generation: number; readonly message: string };

interface LegalState {
  readonly scope: LegalScope;
  readonly documents: LegalDocument[];
  readonly acceptances: LegalAcceptance[];
  readonly settledGeneration: number | null;
  readonly loading: boolean;
  readonly error: LegalError | null;
  readonly acceptingGeneration: number | null;
  readonly reloadKey: number;
}

function createInitialState(accountId: UserId | null): LegalState {
  return {
    scope: { accountId, generation: 0 },
    documents: [],
    acceptances: [],
    settledGeneration: null,
    loading: Boolean(accountId),
    error: null,
    acceptingGeneration: null,
    reloadKey: 0,
  };
}

function resetForScope(state: LegalState, accountId: UserId | null): LegalState {
  return {
    scope: { accountId, generation: state.scope.generation + 1 },
    documents: [],
    acceptances: [],
    settledGeneration: null,
    loading: Boolean(accountId),
    error: null,
    acceptingGeneration: null,
    reloadKey: state.reloadKey,
  };
}

export function useLegalConsent(accountId: UserId | null) {
  const language = useLanguage();
  const [state, setState] = useState<LegalState>(() => createInitialState(accountId));
  if (state.scope.accountId !== accountId) {
    setState(resetForScope(state, accountId));
  }
  const { scope, documents, acceptances, settledGeneration, loading, error, acceptingGeneration, reloadKey } = state;
  const generation = scope.generation;

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    Promise.all([listPublishedLegalDocuments(), listMyAcceptances(accountId), consumePendingLegalAcceptance(accountId)])
      .then(async ([docs, accepted, pendingIds]) => {
        if (!active) return;
        const acceptedSet = new Set(accepted.map((item) => item.documentId));
        const stillMissing = pendingIds.filter((id) => docs.some((doc) => doc.id === id && doc.documentType === 'terms') && !acceptedSet.has(id));
        let nextAcceptances = accepted;
        if (stillMissing.length > 0) {
          await acceptLegalDocuments(accountId, stillMissing);
          nextAcceptances = await listMyAcceptances(accountId);
          if (!active) return;
        }
        if (pendingIds.length > 0) await clearPendingLegalAcceptance(accountId);
        if (!active) return;
        setState((prev) => (prev.scope.generation === generation
          ? { ...prev, documents: docs, acceptances: nextAcceptances, error: null }
          : prev));
      })
      .catch(() => {
        if (!active) return;
        setState((prev) => (prev.scope.generation === generation
          ? { ...prev, error: { generation, message: 'Yasal belgeler yüklenemedi.' } }
          : prev));
      })
      .finally(() => {
        if (!active) return;
        setState((prev) => (prev.scope.generation === generation
          ? { ...prev, settledGeneration: generation, loading: false }
          : prev));
      });
    return () => {
      active = false;
    };
  }, [accountId, generation, reloadKey]);

  const reload = useCallback(() => {
    setState((prev) => ({
      ...prev,
      settledGeneration: null,
      loading: Boolean(prev.scope.accountId),
      error: null,
      acceptingGeneration: null,
      reloadKey: prev.reloadKey + 1,
    }));
  }, []);

  const isCurrent = Boolean(accountId && scope.accountId === accountId && settledGeneration === generation);
  const currentDocuments = isCurrent ? documents : [];
  const currentAcceptances = isCurrent ? acceptances : [];
  const terms = selectTermsDocument(currentDocuments, localeTag(language));
  const missing = useMemo(() => {
    if (!isCurrent || !terms) return [];
    return acceptances.some((item) => item.documentId === terms.id) ? [] : [terms];
  }, [isCurrent, terms, acceptances]);

  const acceptMissing = useCallback(async () => {
    if (!accountId || !isCurrent || missing.length === 0) return;
    const requestGeneration = generation;
    setState((prev) => (prev.scope.generation === requestGeneration
      ? { ...prev, acceptingGeneration: requestGeneration }
      : prev));
    try {
      await acceptLegalDocuments(accountId, missing.map((doc) => doc.id));
      setState((prev) => (prev.scope.generation === requestGeneration
        ? {
            ...prev,
            settledGeneration: null,
            loading: Boolean(prev.scope.accountId),
            error: null,
            acceptingGeneration: null,
            reloadKey: prev.reloadKey + 1,
          }
        : prev));
    } catch {
      setState((prev) => (prev.scope.generation === requestGeneration
        ? {
            ...prev,
            error: { generation: requestGeneration, message: 'Yasal belgeler kaydedilemedi. Tekrar deneyin.' },
            acceptingGeneration: null,
          }
        : prev));
    }
  }, [accountId, isCurrent, generation, missing]);

  return {
    documents: currentDocuments,
    acceptances: currentAcceptances,
    missing,
    loading: Boolean(accountId && (!isCurrent || loading)),
    error: isCurrent && error?.generation === generation ? error.message : null,
    accepting: isCurrent && acceptingGeneration === generation,
    acceptMissing,
    reload,
  };
}
