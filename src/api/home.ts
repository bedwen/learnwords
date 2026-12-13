import { HomeSummary, DetailedStats } from '../types';
import { localRepository } from '../storage/localRepository';
import { isMobileApp } from '../platform';
import { loadNewWordsPerSession, normalizeNewWordLimit } from '../learning/studyQueue';
import { getClientTimeZone, normalizeTimeZone } from '../learning/activityCalendar';

const API_BASE = '/api/home';

function getOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3001';
}

export async function getHomeSummary(newLimit?: number, timeZone?: string): Promise<HomeSummary> {
  const effectiveNewLimit =
    newLimit !== undefined ? normalizeNewWordLimit(newLimit) : loadNewWordsPerSession();
  const effectiveTimeZone =
    timeZone !== undefined ? normalizeTimeZone(timeZone) : getClientTimeZone();

  if (isMobileApp()) {
    return localRepository.getHomeSummary(effectiveNewLimit, effectiveTimeZone);
  }
  const url = new URL(`${API_BASE}/summary`, getOrigin());
  url.searchParams.append('newLimit', String(effectiveNewLimit));
  url.searchParams.append('tz', effectiveTimeZone);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error('Failed to fetch home summary');
  return res.json();
}

export async function getDetailedStats(): Promise<DetailedStats> {
  if (isMobileApp()) {
    return localRepository.getDetailedStats();
  }
  const url = new URL(`${API_BASE}/detailed`, getOrigin());
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error('Failed to fetch detailed stats');
  return res.json();
}

// Backwards compatibility alias
export const getDashboardSummary = getHomeSummary;
