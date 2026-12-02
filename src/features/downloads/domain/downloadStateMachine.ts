import { AppError } from '@/contracts/errors';
import { DOWNLOAD_STATES, type DownloadState } from '@/contracts/models';

/**
 * Exact 11-state Download Manager FSM transition matrix (Section 14).
 * Rejects any illegal jump (e.g., NOT_DOWNLOADED -> READY or DELETING -> DOWNLOADING).
 */
export const ALLOWED_DOWNLOAD_TRANSITIONS: Readonly<Record<DownloadState, readonly DownloadState[]>> = {
  NOT_DOWNLOADED: ['QUEUED'],
  QUEUED: ['DOWNLOADING', 'PAUSED', 'CANCELLED', 'FAILED'],
  DOWNLOADING: ['PAUSED', 'VERIFYING', 'CANCELLED', 'FAILED'],
  PAUSED: ['QUEUED', 'DOWNLOADING', 'CANCELLED', 'DELETING', 'FAILED'],
  VERIFYING: ['INSTALLING', 'FAILED', 'CANCELLED'],
  INSTALLING: ['READY', 'FAILED'],
  READY: ['UPDATE_AVAILABLE', 'DELETING', 'FAILED'],
  UPDATE_AVAILABLE: ['QUEUED', 'DELETING', 'READY', 'FAILED'],
  FAILED: ['QUEUED', 'DELETING', 'CANCELLED', 'NOT_DOWNLOADED'],
  CANCELLED: ['QUEUED', 'NOT_DOWNLOADED', 'DELETING'],
  DELETING: ['NOT_DOWNLOADED', 'FAILED'],
};

export function isValidDownloadState(value: string): value is DownloadState {
  return (DOWNLOAD_STATES as readonly string[]).includes(value);
}

export function canTransitionDownloadState(from: DownloadState, to: DownloadState): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_DOWNLOAD_TRANSITIONS[from].includes(to);
}

export function assertValidDownloadTransition(from: DownloadState, to: DownloadState): void {
  if (!canTransitionDownloadState(from, to)) {
    throw new AppError({
      code: 'CONFLICT',
      messageKey: 'downloads.invalidStateTransition',
      safeMessage: `Geçersiz indirme durum geçişi: ${from} -> ${to}.`,
      retryable: false,
      causeCode: 'INVALID_DOWNLOAD_TRANSITION',
      details: { from, to },
    });
  }
}
