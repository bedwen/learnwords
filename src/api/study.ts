import { WordWithState, ReviewRating, StudyMode } from '../types';
import { localRepository } from '../storage/localRepository';
import { clearCache, getCached, setCached } from './cache';
import { isMobileApp } from '../platform';
import {
  DEFAULT_NEW_WORDS_PER_SESSION,
  loadNewWordsPerSession,
  normalizeNewWordLimit,
} from '../learning/studyQueue';

const API_BASE = '/api/study';

function getOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3001';
}

export async function getStudyQueue(
  folderId?: string,
  mode: StudyMode = 'words',
  practiceAll = false,
  newLimit?: number
): Promise<WordWithState[]> {
  const effectiveNewLimit =
    newLimit !== undefined ? normalizeNewWordLimit(newLimit) : loadNewWordsPerSession();
  const baseCacheKey = `study_queue_${folderId || 'all'}_${mode}`;
  const cacheKey =
    effectiveNewLimit === DEFAULT_NEW_WORDS_PER_SESSION
      ? baseCacheKey
      : `${baseCacheKey}_${effectiveNewLimit}`;

  if (!practiceAll) {
    const cached = getCached<WordWithState[]>(cacheKey);
    if (cached) return cached;
  }

  let queue: WordWithState[];
  if (isMobileApp()) {
    if (practiceAll) {
      queue = await localRepository.getStudyQueue(50, folderId, mode, true);
    } else if (newLimit === undefined && effectiveNewLimit === DEFAULT_NEW_WORDS_PER_SESSION) {
      queue = await localRepository.getStudyQueue(50, folderId, mode);
    } else {
      queue = await localRepository.getStudyQueue(50, folderId, mode, false, effectiveNewLimit);
    }
  } else {
    const url = new URL(`${API_BASE}/queue`, getOrigin());
    if (folderId) {
      url.searchParams.append('folderId', folderId);
    }
    if (mode) {
      url.searchParams.append('mode', mode);
    }
    if (practiceAll) {
      url.searchParams.append('practiceAll', 'true');
    } else {
      url.searchParams.append('newLimit', String(effectiveNewLimit));
    }
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error('Failed to fetch study queue');
    queue = await res.json();
  }

  if (!practiceAll) {
    setCached(cacheKey, queue);
  }
  return queue;
}

export async function submitReview(
  wordId: string,
  rating: ReviewRating,
  mode?: StudyMode
): Promise<WordWithState> {
  let result: WordWithState;
  if (isMobileApp()) {
    result =
      mode === 'sentences'
        ? await localRepository.processReview(wordId, rating, 'sentences')
        : await localRepository.processReview(wordId, rating);
  } else {
    const payload = mode === 'sentences' ? { wordId, rating, mode } : { wordId, rating };
    const res = await fetch(`${API_BASE}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Failed to submit review');
    result = await res.json();
  }
  clearCache('home');
  clearCache('dashboard');
  clearCache('detailed_stats');
  clearCache('study_queue');
  return result;
}
