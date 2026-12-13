import { HomeSummary, DetailedStats } from '../types';
import { localRepository } from '../storage/localRepository';
import { isMobileApp } from '../platform';
import { loadNewWordsPerSession, normalizeNewWordLimit } from '../learning/studyQueue';

const API_BASE = '/api/home';

function getOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3001';
}

export async function getHomeSummary(newLimit?: number): Promise<HomeSummary> {
  const effectiveNewLimit =
    newLimit !== undefined ? normalizeNewWordLimit(newLimit) : loadNewWordsPerSession();

  if (isMobileApp()) {
    return localRepository.getHomeSummary(effectiveNewLimit);
  }
  const url = new URL(`${API_BASE}/summary`, getOrigin());
  url.searchParams.append('newLimit', String(effectiveNewLimit));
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
