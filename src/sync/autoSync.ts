import { syncWithLanPeer, SyncMergeResult } from '../api/data';
import { isMobileApp } from '../platform';

export type AutoSyncFailureCategory =
  | 'in_progress'
  | 'unconfigured'
  | 'throttled'
  | 'offline'
  | 'auth'
  | 'merge';

export interface AutoSyncOutcome {
  ran: boolean;
  summary?: string;
  error?: string;
  failureCategory?: AutoSyncFailureCategory;
  result?: SyncMergeResult;
}

/**
 * Classifies an error thrown during LAN sync into a structured failure category
 * so callers can distinguish expected offline drops from auth or merge errors.
 */
export function classifySyncError(err: unknown): AutoSyncFailureCategory {
  const status = typeof (err as { status?: unknown })?.status === 'number'
    ? (err as { status: number }).status
    : undefined;
  if (status === 401 || status === 403) {
    return 'auth';
  }

  const name = typeof (err as { name?: unknown })?.name === 'string'
    ? (err as { name: string }).name
    : '';
  const message = typeof (err as { message?: unknown })?.message === 'string'
    ? (err as { message: string }).message
    : '';

  if (/\b(401|403)\b|unauthorized|forbidden|pairing token|invalid token|revoked/i.test(message)) {
    return 'auth';
  }

  if (
    name === 'AbortError' ||
    /failed to fetch|networkerror|network request failed|load failed|err_network|econnrefused|etimedout|offline|unreachable|aborted|network disconnected/i.test(
      message
    )
  ) {
    return 'offline';
  }

  return 'merge';
}

/**
 * Returns true only for actionable sync failures that should be surfaced to the user
 * (revoked/expired tokens or unexpected merge/server failures), staying quiet when
 * offline, unconfigured, throttled, or already running.
 */
export function shouldNotifyAutoSyncFailure(outcome: AutoSyncOutcome): boolean {
  if (outcome.ran) return false;
  return outcome.failureCategory === 'auth' || outcome.failureCategory === 'merge';
}

export interface StudyAwareAutoSyncController {
  setIsStudy: (isStudy: boolean) => void;
  trigger: () => Promise<void>;
  hasPendingSync: () => boolean;
}

/**
 * Defers background auto-sync runs while the learner is on `/study`,
 * remembering that a sync was requested and flushing it once they exit `/study`.
 */
export function createStudyAwareAutoSyncController(options: {
  initialIsStudy: boolean;
  runSync: () => Promise<void>;
}): StudyAwareAutoSyncController {
  let isStudy = options.initialIsStudy;
  let pendingSync = false;

  const trigger = async (): Promise<void> => {
    if (isStudy) {
      pendingSync = true;
      return;
    }
    pendingSync = false;
    await options.runSync();
  };

  const setIsStudy = (nextIsStudy: boolean): void => {
    const wasStudy = isStudy;
    isStudy = nextIsStudy;
    if (wasStudy && !nextIsStudy && pendingSync) {
      pendingSync = false;
      void options.runSync();
    }
  };

  return {
    setIsStudy,
    trigger,
    hasPendingSync: () => pendingSync,
  };
}

export const PEER_URL_KEY = 'learnwords-peer-url';
export const PEER_TOKEN_KEY = 'learnwords-peer-token';
export const LAST_SYNC_ATTEMPT_KEY = 'learnwords-last-sync-timestamp';
export const LAST_SUCCESSFUL_SYNC_KEY = 'learnwords-last-successful-sync';

export const THROTTLE_INTERVAL_MS = 30_000; // 30 seconds
export const HEALTH_CHECK_TIMEOUT_MS = 2_000; // 2 seconds

let isSyncRunning = false;

export function isSyncInProgress(): boolean {
  return isSyncRunning;
}

export function resetSyncState(): void {
  isSyncRunning = false;
}

/**
 * Normalizes user-supplied LAN peer URLs (e.g. "192.168.1.42" -> "http://192.168.1.42:3001").
 * On mobile Capacitor WebViews, rejects portless localhost origins ("https://localhost")
 * so the mobile app never treats its own local WebView origin as a remote LAN peer.
 */
export function normalizePeerUrl(input?: string | null): string {
  const raw = (input || '').trim().replace(/\/+$/, '');
  if (!raw) return '';

  const hasProtocol = /^(?:https?|capacitor|ionic):\/\//i.test(raw);
  const withProtocol = hasProtocol ? raw : `http://${raw}`;

  try {
    const url = new URL(withProtocol);
    if (url.protocol === 'capacitor:' || url.protocol === 'ionic:') {
      return '';
    }
    if (isMobileApp() && (url.hostname === 'localhost' || url.hostname === '127.0.0.1') && !url.port) {
      return '';
    }
    const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(url.hostname);
    const isLocalHost =
      url.hostname.endsWith('.local') ||
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1';
    if (!url.port && (isIpv4 || isLocalHost)) {
      url.port = '3001';
    }
    return `${url.protocol}//${url.host}`;
  } catch {
    return raw;
  }
}

export function getStoredPeerUrl(): string | null {
  if (typeof localStorage === 'undefined') return null;
  const saved = localStorage.getItem(PEER_URL_KEY);
  const normalized = normalizePeerUrl(saved);
  return normalized || null;
}

export function getStoredPeerToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  const saved = localStorage.getItem(PEER_TOKEN_KEY)?.trim();
  return saved || null;
}

export function setStoredPeerToken(token: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = token.trim();
  if (trimmed) {
    localStorage.setItem(PEER_TOKEN_KEY, trimmed);
  } else {
    localStorage.removeItem(PEER_TOKEN_KEY);
  }
}

export function getLastSuccessfulSyncTime(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(LAST_SUCCESSFUL_SYNC_KEY);
}

export async function checkPeerHealth(
  peerUrl: string,
  timeoutMs: number = HEALTH_CHECK_TIMEOUT_MS,
  peerToken?: string | null
): Promise<boolean> {
  const normalized = normalizePeerUrl(peerUrl);
  if (!normalized) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const token = (peerToken !== undefined ? peerToken : getStoredPeerToken())?.trim() || '';
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`${normalized}/api/health`, {
      method: 'GET',
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface PeerConnectionCheckResult {
  reachable: boolean;
  authenticated: boolean;
}

/**
 * Verifies both network reachability (/api/health) and bearer token
 * authentication (/api/sync/info) against a LAN peer.
 */
export async function verifyPeerConnection(
  peerUrl: string,
  peerToken?: string | null,
  timeoutMs: number = HEALTH_CHECK_TIMEOUT_MS
): Promise<PeerConnectionCheckResult> {
  const normalized = normalizePeerUrl(peerUrl);
  if (!normalized) return { reachable: false, authenticated: false };

  const reachable = await checkPeerHealth(normalized, timeoutMs, peerToken);
  if (!reachable) {
    return { reachable: false, authenticated: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const token = (peerToken !== undefined ? peerToken : getStoredPeerToken())?.trim() || '';
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`${normalized}/api/sync/info`, {
      method: 'GET',
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      signal: controller.signal,
    });
    if (res.ok) {
      return { reachable: true, authenticated: true };
    }
    if (res.status === 401 || res.status === 403) {
      return { reachable: true, authenticated: false };
    }
    return { reachable: false, authenticated: false };
  } catch {
    return { reachable: false, authenticated: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function autoSync(options?: { force?: boolean }): Promise<AutoSyncOutcome> {
  // Concurrency guard: prevent overlapping runs
  if (isSyncRunning) {
    return { ran: false, error: 'Sync already in progress', failureCategory: 'in_progress' };
  }

  const peerUrl = getStoredPeerUrl();
  if (!peerUrl) {
    return { ran: false, error: 'No peer URL configured', failureCategory: 'unconfigured' };
  }

  const peerToken = getStoredPeerToken();
  const now = Date.now();

  // Throttling: ignore calls within 30 seconds unless force is true
  if (!options?.force && typeof localStorage !== 'undefined') {
    const lastAttemptStr = localStorage.getItem(LAST_SYNC_ATTEMPT_KEY);
    if (lastAttemptStr) {
      const lastAttempt = parseInt(lastAttemptStr, 10);
      if (!Number.isNaN(lastAttempt) && now - lastAttempt < THROTTLE_INTERVAL_MS) {
        return {
          ran: false,
          error: 'Throttled: less than 30s since last attempt',
          failureCategory: 'throttled',
        };
      }
    }
  }

  isSyncRunning = true;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LAST_SYNC_ATTEMPT_KEY, now.toString());
  }

  try {
    // Health check with 2-second timeout
    const isHealthy = await checkPeerHealth(peerUrl, HEALTH_CHECK_TIMEOUT_MS, peerToken);
    if (!isHealthy) {
      // Fails silently when PC is offline/unreachable
      return {
        ran: false,
        error: 'Peer is offline or unreachable',
        failureCategory: 'offline',
      };
    }

    const response = await syncWithLanPeer(peerUrl, peerToken || undefined);
    if (response.success) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LAST_SUCCESSFUL_SYNC_KEY, new Date().toISOString());
      }
      return {
        ran: true,
        summary: response.summary,
        result: response.result,
      };
    }

    return { ran: false, error: 'Sync failed', failureCategory: 'merge' };
  } catch (err: any) {
    const failureCategory = classifySyncError(err);
    return {
      ran: false,
      error: err?.message || 'Sync network error',
      failureCategory,
    };
  } finally {
    isSyncRunning = false;
  }
}
