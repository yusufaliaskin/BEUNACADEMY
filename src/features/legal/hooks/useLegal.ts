import { useCallback, useEffect, useState } from 'react';
import type { UserId } from '@/contracts/models';
import { acceptLegalDocuments, consumePendingLegalAcceptance, listMyAcceptances, listPublishedLegalDocuments, type LegalAcceptance, type LegalDocument } from '../data/legalRepository';

export function useLegalConsent(accountId: UserId | null) {
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [acceptances, setAcceptances] = useState<LegalAcceptance[]>([]);
  const [loading, setLoading] = useState(Boolean(accountId));
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    Promise.all([listPublishedLegalDocuments(), listMyAcceptances(accountId), consumePendingLegalAcceptance()])
      .then(async ([docs, accepted, pendingIds]) => {
        if (!active) return;
        const acceptedSet = new Set(accepted.map((item) => item.documentId));
        const stillMissing = pendingIds.filter((id) => docs.some((doc) => doc.id === id) && !acceptedSet.has(id));
        if (stillMissing.length > 0) {
          await acceptLegalDocuments(accountId, stillMissing);
          const refreshed = await listMyAcceptances(accountId);
          if (!active) return;
          setAcceptances(refreshed);
        } else {
          setAcceptances(accepted);
        }
        setDocuments(docs);
        setError(null);
      })
      .catch(() => {
        if (active) setError('Yasal belgeler yüklenemedi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accountId, reloadKey]);

  const reload = useCallback(() => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  }, []);

  const acceptedIds = new Set(acceptances.map((item) => item.documentId));
  const missing = documents.filter((doc) => !acceptedIds.has(doc.id));

  const acceptMissing = useCallback(async () => {
    if (!accountId || missing.length === 0) return;
    setAccepting(true);
    try {
      await acceptLegalDocuments(accountId, missing.map((doc) => doc.id));
      setReloadKey((key) => key + 1);
    } finally {
      setAccepting(false);
    }
  }, [accountId, missing]);

  return { documents, acceptances, missing, loading, error, accepting, acceptMissing, reload };
}
