import { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Folder as FolderIcon,
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  Keyboard,
  Languages,
  Volume2,
  Undo2,
  Pencil,
} from 'lucide-react';
import {
  WordWithState,
  ReviewRating,
  Folder,
  FolderListResponse,
  StudyFocus,
  StudyMode,
  StudySessionKind,
  FlashcardDirection,
  SessionReviewItem,
  UpdateWordDto,
  HomeSummary,
} from '../types';
import { getStudyQueue, submitReview } from '../api/study';
import { getHomeSummary } from '../api/home';
import { updateWord } from '../api/words';
import { getFolders } from '../api/folders';
import { clearCache, getCached, setCached } from '../api/cache';
import {
  NEW_WORDS_PER_SESSION_PRESETS,
  NewWordsPerSessionPreset,
  countQueueSplit,
  loadNewWordsPerSession,
  saveNewWordsPerSession,
} from '../learning/studyQueue';
import {
  applyStudyRating,
  canRequeueCard,
  countActiveReDrills,
  hasActiveStudyProgress,
  isReDrillCard,
  patchWordInSession,
  PendingReview,
  SentenceAttemptSnapshot,
  UNDO_WINDOW_MS,
} from '../learning/studySession';
import {
  canSpeakFlashcardWord,
  loadFlashcardDirection,
  saveFlashcardDirection,
} from '../learning/flashcardDirection';
import { isSpeechSupported, speakText, stopSpeech } from '../lib/speech';
import { applyInert, useInert } from '../hooks/useInert';
import { useStudyShortcutsPreference } from '../hooks/useStudyShortcutsPreference';
import { useToast } from '../context/ToastContext';
import { useBackButtonHandler } from '../context/BackButtonContext';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { WordForm } from '../components/words/WordForm';
import { SentencePracticeView } from '../components/study/SentencePracticeView';
import { SessionSummary } from '../components/study/SessionSummary';
import { StudyEmptyState } from '../components/study/StudyEmptyState';
import { SrsRatingBar } from '../components/study/SrsRatingBar';
import { StudyUndoBar } from '../components/study/StudyUndoBar';
import { StudyLeaveSheet, type StudyLeaveAction } from '../components/study/StudyLeaveSheet';

interface StudyProps {
  folderId?: string;
}

export function isInteractiveShortcutTarget(
  target: { tagName?: string; closest?: (selector: string) => unknown } | null
): boolean {
  if (!target) return false;
  const tag = target.tagName ?? '';
  if (['BUTTON', 'A'].includes(tag)) return true;
  return (
    typeof target.closest === 'function' &&
    Boolean(target.closest('button, a, [role="button"]'))
  );
}

export async function runNavigateAfterFlush(
  stopSpeechFn: () => void,
  flushPendingReviewFn: () => Promise<void>,
  navigateFn: (path: string) => void,
  path: string
): Promise<void> {
  stopSpeechFn();
  await flushPendingReviewFn();
  navigateFn(path);
}

export function getUndoOverlayBottomClass({
  queueLength,
  isActiveCardRevealed,
  isCurrentReDrill,
  sessionKind,
}: {
  queueLength: number;
  isActiveCardRevealed: boolean;
  isCurrentReDrill: boolean;
  sessionKind: StudySessionKind;
}): string {
  if (queueLength === 0) {
    return 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] md:bottom-5';
  }
  if (isActiveCardRevealed && !isCurrentReDrill && sessionKind !== 'practice') {
    return queueLength === 1
      ? 'bottom-[calc(11.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(7rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
      : 'bottom-[calc(9.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5';
  }
  return 'bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5';
}

export function Study({ folderId }: StudyProps = {}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [queue, setQueue] = useState<WordWithState[]>([]);
  const [sessionReviews, setSessionReviews] = useState<SessionReviewItem[]>([]);
  const [reDrillCounts, setReDrillCounts] = useState<Record<string, number>>({});
  const [missedWords, setMissedWords] = useState<WordWithState[]>([]);
  const [sessionKind, setSessionKind] = useState<StudySessionKind>('scheduled');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // State for the current card
  const [flashcardDirection, setFlashcardDirection] = useState<FlashcardDirection>(
    () => loadFlashcardDirection()
  );
  const [isRevealed, setIsRevealed] = useState(false);
  const [sentenceIsRevealed, setSentenceIsRevealed] = useState(false);
  const { shortcutsEnabled, toggleShortcuts } = useStudyShortcutsPreference();
  const [submitting, setSubmitting] = useState(false);
  // When true, disables CSS transition so the next card resets cleanly
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [activeSpeechTarget, setActiveSpeechTarget] = useState<
    'front' | 'back-word' | 'back-sentence' | null
  >(null);
  const speechSupported = isSpeechSupported();

  const handleSpeak = useCallback(
    (target: 'front' | 'back-word' | 'back-sentence', text: string) => {
      if (!isSpeechSupported()) return;
      const started = speakText(text, {
        lang: 'en-US',
        onStart: () => setActiveSpeechTarget(target),
        onEnd: () => setActiveSpeechTarget((current) => (current === target ? null : current)),
        onError: () => {
          setActiveSpeechTarget((current) => (current === target ? null : current));
          toast.info('Pronunciation audio is unavailable on this device.');
        },
      });
      if (!started) {
        setActiveSpeechTarget(null);
        toast.info('Pronunciation audio is unavailable on this device.');
      }
    },
    [toast]
  );

  const handleSpeechError = useCallback(
    (message: string) => {
      toast.info(message);
    },
    [toast]
  );

  // Stop active pronunciation audio when flipping a card or moving to a different card
  const currentQueueWordId = queue[0]?.id;
  useEffect(() => {
    stopSpeech();
  }, [isRevealed, currentQueueWordId]);

  const handleFlashcardDirectionChange = useCallback((nextDirection: FlashcardDirection) => {
    setFlashcardDirection(nextDirection);
    saveFlashcardDirection(nextDirection);
    stopSpeech();
    setIsRevealed(false);
  }, []);

  // Single-step 5-second deferred-commit undo buffer
  const [pendingReview, setPendingReview] = useState<PendingReview | null>(null);
  const pendingReviewRef = useRef<PendingReview | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightFlushRef = useRef<Promise<void> | null>(null);
  const [sentenceRestoreKey, setSentenceRestoreKey] = useState(0);
  const [restoredSentenceAttempt, setRestoredSentenceAttempt] =
    useState<SentenceAttemptSnapshot | null>(null);

  // In-session word editing modal & leave confirmation sheet
  const [editingWord, setEditingWord] = useState<WordWithState | null>(null);
  const [isEditWordDirty, setIsEditWordDirty] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<StudyLeaveAction | null>(null);
  const leaveConfirmOpen = pendingLeaveAction !== null;

  // Folder filtering
  const [activeFolderId, setActiveFolderId] = useState<string | undefined>(
    () => searchParams.get('folderId') || folderId || undefined
  );
  const cachedFolders = getCached<FolderListResponse>('folders_list');
  const [folderSummary, setFolderSummary] = useState<FolderListResponse | null>(
    cachedFolders ?? null
  );
  const [foldersLoaded, setFoldersLoaded] = useState<boolean>(Boolean(cachedFolders));
  const [folders, setFolders] = useState<Folder[]>(cachedFolders ? cachedFolders.folders : []);
  const [folderSwitcherOpen, setFolderSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const folderSwitcherTriggerRef = useRef<HTMLButtonElement>(null);
  const showAnswerButtonRef = useRef<HTMLButtonElement>(null);
  const backFaceNodeRef = useRef<HTMLDivElement | null>(null);

  const frontFace = useInert<HTMLDivElement>(isRevealed, (frontNode) => {
    if (typeof document !== 'undefined' && frontNode.contains(document.activeElement)) {
      const backNode = backFaceNodeRef.current;
      if (backNode) {
        applyInert(backNode, false);
        backNode.focus({ preventScroll: true });
      }
    }
  });

  const backFace = useInert<HTMLDivElement>(!isRevealed, (backNode) => {
    if (typeof document !== 'undefined' && backNode.contains(document.activeElement)) {
      const showAnswerBtn = showAnswerButtonRef.current;
      if (showAnswerBtn) {
        showAnswerBtn.focus({ preventScroll: true });
      } else if (frontFace.nodeRef.current) {
        applyInert(frontFace.nodeRef.current, false);
        frontFace.nodeRef.current.focus({ preventScroll: true });
      }
    }
  });

  const setBackFaceRef = useCallback(
    (node: HTMLDivElement | null) => {
      backFaceNodeRef.current = node;
      backFace.ref(node);
    },
    [backFace.ref]
  );

  // Session pacing preference & popover
  const [newWordsLimit, setNewWordsLimit] = useState<NewWordsPerSessionPreset>(
    () => loadNewWordsPerSession()
  );
  const [pacingPopoverOpen, setPacingPopoverOpen] = useState(false);
  const pacingPopoverRef = useRef<HTMLDivElement>(null);
  const [libraryNewWordCount, setLibraryNewWordCount] = useState<number | null>(() => {
    const cachedSummary = getCached<HomeSummary>('home_summary');
    return typeof cachedSummary?.newWordCount === 'number' ? cachedSummary.newWordCount : null;
  });

  const handleNewWordsLimitChange = useCallback(
    (nextLimit: NewWordsPerSessionPreset) => {
      if (nextLimit === newWordsLimit) return;
      saveNewWordsPerSession(nextLimit);
      clearCache('study_queue');
      clearCache('home');
      setNewWordsLimit(nextLimit);
      setIsRevealed(false);
    },
    [newWordsLimit]
  );

  // Sync activeFolderId if URL search parameters change
  useEffect(() => {
    const urlFolderId = searchParams.get('folderId') || folderId || undefined;
    setActiveFolderId(urlFolderId);
  }, [searchParams, folderId]);

  // Load folders for the switcher, word labels, and empty-deck detection
  useEffect(() => {
    getFolders()
      .then((data) => {
        setFolderSummary(data);
        setFolders(data.folders);
        setCached('folders_list', data);
      })
      .catch(console.error)
      .finally(() => {
        setFoldersLoaded(true);
      });
  }, []);

  // Close switcher and pacing popover on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setFolderSwitcherOpen(false);
      }
      if (pacingPopoverRef.current && !pacingPopoverRef.current.contains(e.target as Node)) {
        setPacingPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const activeReDrillCount = countActiveReDrills(queue, reDrillCounts);
  const hasActiveProgress = hasActiveStudyProgress(queue, sessionReviews, reDrillCounts);

  const flushPendingReview = useCallback(async () => {
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    const pending = pendingReviewRef.current;
    if (!pending) {
      if (inFlightFlushRef.current) {
        await inFlightFlushRef.current;
      }
      return;
    }

    pendingReviewRef.current = null;
    setPendingReview(null);

    if (!pending.shouldSubmitReview) {
      if (inFlightFlushRef.current) {
        await inFlightFlushRef.current;
      }
      return;
    }

    const previousInFlight = inFlightFlushRef.current;
    const flushPromise = (async () => {
      if (previousInFlight) {
        await previousInFlight;
      }
      try {
        await submitReview(pending.wordId, pending.rating, pending.mode);
      } catch (err) {
        console.error('Failed to submit review:', err);
        toast.error('Failed to submit review. Please try again.');
      }
    })();

    inFlightFlushRef.current = flushPromise;
    try {
      await flushPromise;
    } finally {
      if (inFlightFlushRef.current === flushPromise) {
        inFlightFlushRef.current = null;
      }
    }
  }, [toast]);

  const navigateAfterFlush = useCallback(
    async (path: string) => {
      await runNavigateAfterFlush(stopSpeech, flushPendingReview, navigate, path);
    },
    [flushPendingReview, navigate]
  );

  const leaveStudySession = useCallback(
    async (trigger: 'back' | 'exit-button') => {
      stopSpeech();
      await flushPendingReview();
      setPendingLeaveAction(null);
      if (trigger === 'back' && typeof window !== 'undefined' && window.history.length > 1) {
        navigate(-1);
      } else {
        navigate('/');
      }
    },
    [flushPendingReview, navigate]
  );

  const handleRequestExit = useCallback(
    (trigger: 'back' | 'exit-button') => {
      if (hasActiveProgress) {
        setFolderSwitcherOpen(false);
        setPendingLeaveAction({ type: 'exit', trigger });
        return;
      }
      void leaveStudySession(trigger);
    },
    [hasActiveProgress, leaveStudySession]
  );

  // LIFO back-button stack: active session guard sits below folder switcher & modals
  useBackButtonHandler(hasActiveProgress && !leaveConfirmOpen, () => {
    setPendingLeaveAction({ type: 'exit', trigger: 'back' });
  });
  useBackButtonHandler(folderSwitcherOpen, () => setFolderSwitcherOpen(false));
  useBackButtonHandler(pacingPopoverOpen, () => setPacingPopoverOpen(false));

  // Flush any buffered review and stop speech on unmount or tab close
  useEffect(() => {
    const handlePageLeave = () => {
      stopSpeech();
      void flushPendingReview();
    };
    window.addEventListener('pagehide', handlePageLeave);
    window.addEventListener('beforeunload', handlePageLeave);
    return () => {
      window.removeEventListener('pagehide', handlePageLeave);
      window.removeEventListener('beforeunload', handlePageLeave);
      stopSpeech();
      void flushPendingReview();
    };
  }, [flushPendingReview]);

  // Study mode: 'words' (default) or 'sentences'
  const currentMode: StudyMode = searchParams.get('mode') === 'sentences' ? 'sentences' : 'words';
  const studyFocus: StudyFocus | undefined =
    searchParams.get('focus') === 'difficult' ? 'difficult' : undefined;

  const performModeSwitch = useCallback(
    async (nextMode: StudyMode) => {
      stopSpeech();
      await flushPendingReview();
      setPendingLeaveAction(null);
      setRestoredSentenceAttempt(null);
      setSessionKind('scheduled');
      setSessionReviews([]);
      setReDrillCounts({});
      setMissedWords([]);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('focus');
        if (nextMode === 'sentences') {
          next.set('mode', 'sentences');
        } else {
          next.delete('mode');
        }
        return next;
      });
      setIsRevealed(false);
      setSentenceIsRevealed(false);
    },
    [flushPendingReview, setSearchParams]
  );

  const toggleMode = useCallback(() => {
    const nextMode: StudyMode = currentMode === 'words' ? 'sentences' : 'words';
    if (hasActiveProgress) {
      setFolderSwitcherOpen(false);
      setPendingLeaveAction({ type: 'switch-mode', targetMode: nextMode });
      return;
    }
    void performModeSwitch(nextMode);
  }, [currentMode, hasActiveProgress, performModeSwitch]);

  const fetchQueue = useCallback(
    async (practiceAll = false) => {
      await flushPendingReview();
      setRestoredSentenceAttempt(null);
      setLoading(true);
      const isPracticeSession = practiceAll || studyFocus === 'difficult';
      setSessionKind(isPracticeSession ? 'practice' : 'scheduled');
      if (isPracticeSession) {
        setSessionReviews([]);
        setReDrillCounts({});
        setMissedWords([]);
      }
      try {
        const data = await getStudyQueue(
          activeFolderId,
          currentMode,
          practiceAll === true,
          studyFocus,
          newWordsLimit
        );
        setQueue(data);
        setReDrillCounts({});
        setError(null);
      } catch (err) {
        setError('Failed to load study queue.');
      } finally {
        setLoading(false);
      }
    },
    [activeFolderId, currentMode, studyFocus, flushPendingReview, newWordsLimit]
  );

  // Refresh library unstudied word count for the pacing popover metadata
  useEffect(() => {
    let active = true;
    getHomeSummary(newWordsLimit)
      .then((summary) => {
        if (active && typeof summary.newWordCount === 'number') {
          setLibraryNewWordCount(summary.newWordCount);
        }
      })
      .catch(() => {
        // Non-critical metadata for pacing popover
      });
    return () => {
      active = false;
    };
  }, [newWordsLimit, sessionReviews.length]);

  const handleDrillMissed = useCallback(
    (words: WordWithState[]) => {
      if (words.length === 0) return;
      stopSpeech();
      void flushPendingReview();
      setRestoredSentenceAttempt(null);
      setSessionKind('practice');
      setSessionReviews([]);
      setReDrillCounts({});
      setMissedWords([]);
      setIsRevealed(false);
      setSentenceIsRevealed(false);
      setQueue(words);
    },
    [flushPendingReview]
  );

  useEffect(() => {
    fetchQueue(false);
  }, [fetchQueue]);

  useEffect(() => {
    const handleSynced = () => {
      fetchQueue(false);
      getFolders()
        .then((data) => {
          setFolderSummary(data);
          setFolders(data.folders);
          setCached('folders_list', data);
        })
        .catch(console.error)
        .finally(() => {
          setFoldersLoaded(true);
        });
    };
    window.addEventListener('learnwords:synced', handleSynced);
    return () => window.removeEventListener('learnwords:synced', handleSynced);
  }, [fetchQueue]);

  const handleRating = useCallback(
    async (rating: ReviewRating, sentenceAttempt?: SentenceAttemptSnapshot) => {
      if (queue.length === 0 || submitting) return;

      setSubmitting(true);
      stopSpeech();
      setRestoredSentenceAttempt(null);

      if (pendingReviewRef.current) {
        void flushPendingReview();
      }

      const currentWord = queue[0];
      const previousState = {
        queue,
        sessionReviews,
        reDrillCounts,
        missedWords,
        sessionKind,
      };
      const isPracticeRating =
        sessionKind === 'practice' || isReDrillCard(currentWord.id, reDrillCounts);

      const transition = applyStudyRating(previousState, rating, currentMode);

      setIsTransitioning(true);
      setIsRevealed(false);
      setSentenceIsRevealed(false);
      setQueue(transition.queue);
      setSessionReviews(transition.sessionReviews);
      setReDrillCounts(transition.reDrillCounts);
      setMissedWords(transition.missedWords);

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsTransitioning(false);
        });
      });

      const nextPending: PendingReview = {
        wordId: currentWord.id,
        wordText: currentWord.word,
        rating,
        mode: currentMode,
        shouldSubmitReview: transition.shouldSubmitReview,
        isPracticeRating,
        previousState,
        ...(sentenceAttempt !== undefined ? { sentenceAttempt } : {}),
      };

      pendingReviewRef.current = nextPending;
      setPendingReview(nextPending);

      undoTimerRef.current = setTimeout(() => {
        void flushPendingReview();
      }, UNDO_WINDOW_MS);

      setSubmitting(false);
    },
    [
      queue,
      sessionReviews,
      reDrillCounts,
      missedWords,
      sessionKind,
      submitting,
      currentMode,
      flushPendingReview,
    ]
  );

  const handleUndo = useCallback(() => {
    const pending = pendingReviewRef.current;
    if (!pending) return;

    stopSpeech();
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    pendingReviewRef.current = null;
    setPendingReview(null);

    setIsTransitioning(true);
    setQueue(pending.previousState.queue);
    setSessionReviews(pending.previousState.sessionReviews);
    setReDrillCounts(pending.previousState.reDrillCounts);
    setMissedWords(pending.previousState.missedWords);
    setSessionKind(pending.previousState.sessionKind ?? 'scheduled');
    setIsRevealed(true);
    setSentenceIsRevealed(false);
    if (pending.mode === 'sentences') {
      setRestoredSentenceAttempt(pending.sentenceAttempt ?? null);
      setSentenceRestoreKey((k) => k + 1);
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsTransitioning(false);
      });
    });
  }, []);

  const handleSaveWordEdit = useCallback(
    async (data: UpdateWordDto) => {
      if (!editingWord) return;
      const updated = await updateWord(editingWord.id, data);
      setQueue((prev) =>
        patchWordInSession(
          { queue: prev, sessionReviews: [], reDrillCounts: {}, missedWords: [] },
          updated
        ).queue
      );
      setMissedWords((prev) =>
        patchWordInSession(
          { queue: [], sessionReviews: [], reDrillCounts: {}, missedWords: prev },
          updated
        ).missedWords
      );
      if (pendingReviewRef.current) {
        const patchedPending: PendingReview = {
          ...pendingReviewRef.current,
          wordText:
            pendingReviewRef.current.wordId === updated.id
              ? updated.word
              : pendingReviewRef.current.wordText,
          previousState: patchWordInSession(pendingReviewRef.current.previousState, updated),
        };
        pendingReviewRef.current = patchedPending;
        setPendingReview(patchedPending);
      }
      setIsEditWordDirty(false);
      setEditingWord(null);
      toast.success('Word updated');
    },
    [editingWord, toast]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (editingWord || leaveConfirmOpen) return;

      if (e.key === 'Escape' && folderSwitcherOpen) {
        e.preventDefault();
        setFolderSwitcherOpen(false);
        folderSwitcherTriggerRef.current?.focus();
        return;
      }
      if (folderSwitcherOpen) return;

      if (e.key === 'Escape' && pacingPopoverOpen) {
        e.preventDefault();
        setPacingPopoverOpen(false);
        return;
      }
      if (pacingPopoverOpen) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target?.isContentEditable) return;

      // Ctrl+Z / Cmd+Z undo across both flashcards and sentence modes
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'z'
      ) {
        if (pendingReviewRef.current) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }

      if (currentMode !== 'words') return;

      const isInteractiveTarget = isInteractiveShortcutTarget(target);

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !isInteractiveTarget) {
        if (queue.length > 0 && !loading && !submitting) {
          e.preventDefault();
          setIsRevealed((prev) => !prev);
        }
        return;
      }

      if (e.key === 'Enter' && !isInteractiveTarget) {
        if (!isRevealed && queue.length > 0 && !loading && !submitting) {
          e.preventDefault();
          setIsRevealed(true);
        }
        return;
      }

      if (!shortcutsEnabled) return;

      if (!e.ctrlKey && !e.metaKey && !e.altKey && queue.length > 0 && !loading) {
        const lower = e.key.toLowerCase();
        if (lower === 'a') {
          if (!isSpeechSupported() || !canSpeakFlashcardWord(flashcardDirection, isRevealed)) {
            return;
          }
          e.preventDefault();
          handleSpeak(isRevealed ? 'back-word' : 'front', queue[0].word);
          return;
        }
        if (lower === 'e') {
          e.preventDefault();
          setEditingWord(queue[0]);
          return;
        }
      }

      if (isRevealed && !submitting && queue.length > 0) {
        const isBinaryPracticeBar =
          sessionKind === 'practice' || isReDrillCard(queue[0].id, reDrillCounts);
        if (isBinaryPracticeBar) {
          if (e.key === '1') {
            handleRating('again');
          } else if (e.key === '2') {
            handleRating('good');
          }
          return;
        }
        switch (e.key) {
          case '1':
            handleRating('again');
            break;
          case '2':
            handleRating('hard');
            break;
          case '3':
            handleRating('good');
            break;
          case '4':
            handleRating('easy');
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentMode,
    flashcardDirection,
    isRevealed,
    queue,
    reDrillCounts,
    sessionKind,
    loading,
    submitting,
    handleRating,
    handleUndo,
    handleSpeak,
    editingWord,
    leaveConfirmOpen,
    folderSwitcherOpen,
    pacingPopoverOpen,
    shortcutsEnabled,
  ]);

  const getWordFolderLabels = (word: WordWithState): string => {
    if (!word.folderIds || word.folderIds.length === 0) {
      return 'Ungrouped';
    }
    return word.folderIds
      .map((id) => folders.find((f) => f.id === id)?.name || 'Unknown')
      .join(', ');
  };

  const getFolderNameById = useCallback(
    (fId: string | undefined): string => {
      if (!fId) return 'All Words';
      if (fId === 'ungrouped') return 'Ungrouped';
      return folders.find((f) => f.id === fId)?.name || 'Folder';
    },
    [folders]
  );

  const getActiveFolderName = (): string => getFolderNameById(activeFolderId);

  const performFolderSwitch = useCallback(
    async (fId: string | undefined) => {
      stopSpeech();
      await flushPendingReview();
      setPendingLeaveAction(null);
      setRestoredSentenceAttempt(null);
      setActiveFolderId(fId);
      setSessionKind('scheduled');
      setSessionReviews([]);
      setReDrillCounts({});
      setMissedWords([]);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('focus');
        if (fId) {
          next.set('folderId', fId);
        } else {
          next.delete('folderId');
        }
        return next;
      });
      setFolderSwitcherOpen(false);
      setIsRevealed(false);
      setSentenceIsRevealed(false);
    },
    [flushPendingReview, setSearchParams]
  );

  const handleFolderSwitch = (fId: string | undefined) => {
    if (fId === activeFolderId) {
      setFolderSwitcherOpen(false);
      return;
    }
    if (hasActiveProgress) {
      setFolderSwitcherOpen(false);
      setPendingLeaveAction({
        type: 'switch-folder',
        folderId: fId,
        folderName: getFolderNameById(fId),
      });
      return;
    }
    void performFolderSwitch(fId);
  };

  const handleConfirmLeaveAction = useCallback(async () => {
    const action = pendingLeaveAction;
    if (!action) return;
    if (action.type === 'exit') {
      await leaveStudySession(action.trigger);
    } else if (action.type === 'switch-mode') {
      await performModeSwitch(action.targetMode);
    } else if (action.type === 'switch-folder') {
      await performFolderSwitch(action.folderId);
    }
  }, [pendingLeaveAction, leaveStudySession, performModeSwitch, performFolderSwitch]);

  const getStatusLabel = (mastery: number) => {
    const statuses = ['New', 'Learning', 'Familiar', 'Strong', 'Mastered'];
    return statuses[mastery] || 'New';
  };

  const MobileExitBar = () => (
    <div className="flex md:hidden items-center justify-between w-full px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2 border-b border-border bg-background shrink-0">
      <button
        type="button"
        onClick={() => {
          void navigateAfterFlush('/');
        }}
        className="inline-flex items-center gap-1.5 min-h-[44px] -ml-2 px-2 text-sm font-medium text-muted-foreground hover:text-foreground touch-manipulation"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Home</span>
      </button>
      <span className="text-xs font-medium text-muted-foreground">
        {currentMode === 'sentences' ? 'Sentence Practice' : 'Study'}
      </span>
      <div className="w-14" />
    </div>
  );

  useEffect(() => {
    if (currentMode !== 'sentences' || queue.length === 0) {
      setSentenceIsRevealed(false);
    }
  }, [currentMode, queue.length]);

  const isMobilePinnedStage = queue.length > 0;
  const isCurrentReDrill = isMobilePinnedStage ? isReDrillCard(queue[0].id, reDrillCounts) : false;
  const isActiveCardRevealed = currentMode === 'sentences' ? sentenceIsRevealed : isRevealed;
  const undoOverlayBottomClass = getUndoOverlayBottomClass({
    queueLength: queue.length,
    isActiveCardRevealed,
    isCurrentReDrill,
    sessionKind,
  });

  const undoOverlay = pendingReview ? (
    <div
      data-testid="study-undo-overlay"
      className={`fixed inset-x-0 ${undoOverlayBottomClass} z-40 pointer-events-none flex justify-center px-4 transition-[bottom] duration-200 ease-out`}
    >
      <StudyUndoBar
        word={pendingReview.wordText}
        rating={pendingReview.rating}
        isPracticeRating={pendingReview.isPracticeRating}
        onUndo={handleUndo}
      />
    </div>
  ) : null;

  const isActiveCollectionEmpty = (() => {
    if (!folderSummary) return false;
    const totalWords =
      folderSummary.totalWordCount ??
      folderSummary.folders.reduce((sum, f) => sum + f.wordCount, 0) +
        folderSummary.ungroupedCount;
    if (totalWords === 0) return true;
    if (activeFolderId === 'ungrouped') {
      return folderSummary.ungroupedCount === 0;
    }
    if (activeFolderId) {
      const activeFolder = folderSummary.folders.find((f) => f.id === activeFolderId);
      return activeFolder ? activeFolder.wordCount === 0 : false;
    }
    return false;
  })();

  if ((loading && queue.length === 0) || (queue.length === 0 && !foldersLoaded && !error)) {
    return (
      <>
        <div className="min-h-[100dvh] md:min-h-[calc(100vh-140px)] flex flex-col">
          <MobileExitBar />
          <div className="flex-1 py-24 flex flex-col items-center justify-center space-y-4">
            <div className="h-8 w-8 border-2 border-border border-t-primary rounded-full animate-spin" />
            <p className="text-sm text-muted-foreground">Preparing study queue...</p>
          </div>
        </div>
        {undoOverlay}
      </>
    );
  }

  if (error) {
    return (
      <>
        <div className="min-h-[100dvh] md:min-h-[calc(100vh-140px)] flex flex-col">
          <MobileExitBar />
          <div className="flex-1 py-24 px-4 flex flex-col items-center justify-center text-center space-y-4">
            <p className="text-destructive font-medium">{error}</p>
            <Button onClick={() => fetchQueue(false)} variant="outline">
              Retry
            </Button>
          </div>
        </div>
        {undoOverlay}
      </>
    );
  }

  if (queue.length === 0) {
    if (sessionReviews.length > 0) {
      return (
        <>
          <div className="min-h-[100dvh] md:min-h-0 flex flex-col">
            <MobileExitBar />
            <SessionSummary
              reviews={sessionReviews}
              mode={currentMode}
              sessionKind={sessionKind}
              folderName={getActiveFolderName()}
              missedWords={missedWords}
              onDrillMissed={handleDrillMissed}
              onPracticeAll={() => fetchQueue(true)}
              onToggleMode={toggleMode}
              onNavigateHome={() => {
                void navigateAfterFlush('/');
              }}
              onNavigateWords={() => {
                void navigateAfterFlush('/words');
              }}
            />
          </div>
          {undoOverlay}
        </>
      );
    }

    const isDifficultFocus = studyFocus === 'difficult';

    return (
      <>
        <div className="min-h-[100dvh] md:min-h-0 flex flex-col">
          <MobileExitBar />
          <StudyEmptyState
            mode={currentMode}
            folderName={activeFolderId ? getActiveFolderName() : undefined}
            isFolderFiltered={Boolean(activeFolderId)}
            isEmptyDeck={isActiveCollectionEmpty}
            isDifficultFocus={isDifficultFocus}
            onPracticeAll={
              isActiveCollectionEmpty || isDifficultFocus ? undefined : () => fetchQueue(true)
            }
            onToggleMode={isActiveCollectionEmpty || isDifficultFocus ? undefined : toggleMode}
            onClearFocus={
              isDifficultFocus
                ? () => {
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev);
                      next.delete('focus');
                      return next;
                    });
                  }
                : undefined
            }
            onNavigateWords={() => {
              void navigateAfterFlush('/words');
            }}
            onNavigateData={() => {
              void navigateAfterFlush('/data');
            }}
            onNavigateStatistics={() => {
              void navigateAfterFlush('/statistics');
            }}
            onNavigateHome={() => {
              void navigateAfterFlush('/');
            }}
          />
        </div>
        {undoOverlay}
      </>
    );
  }

  const currentWord = queue[0];
  const canRequeueCurrent = canRequeueCard(currentWord.id, reDrillCounts) && queue.length > 1;
  const totalInSession = sessionReviews.length + Math.max(0, queue.length - activeReDrillCount);
  const progressPercent = totalInSession > 0 ? Math.min(100, Math.round((sessionReviews.length / totalInSession) * 100)) : 0;
  const queueUnit =
    currentMode === 'sentences'
      ? queue.length === 1
        ? 'sentence'
        : 'sentences'
      : queue.length === 1
        ? 'word'
        : 'words';
  const stageMaxWidth = currentMode === 'sentences' ? 'max-w-[640px]' : 'max-w-[560px]';
  const { dueCount: dueInQueue, newCount: newInQueue } = countQueueSplit(queue, currentMode);
  const waitingUnstudiedCount =
    !activeFolderId && currentMode === 'words' && libraryNewWordCount !== null
      ? Math.max(0, libraryNewWordCount - newInQueue)
      : 0;

  return (
    <div
      className="flex flex-col items-center w-full h-[100dvh] overflow-y-auto md:h-auto md:min-h-[calc(100vh-140px)] md:overflow-visible md:justify-center"
    >
      {/* Minimal Session Top Bar */}
      <div
        className={`w-full ${stageMaxWidth} px-4 md:px-0 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] md:pt-0 pb-2 md:pb-3 shrink-0`}
      >
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            {/* Mobile-only quiet exit button */}
            <button
              type="button"
              onClick={() => handleRequestExit('exit-button')}
              aria-label="Exit study session"
              className="md:hidden inline-flex items-center justify-center h-11 w-11 -ml-3 rounded-lg text-muted-foreground hover:text-foreground active:bg-secondary/70 transition-colors touch-manipulation shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            {/* Folder Switcher */}
            <div className="relative min-w-0" ref={switcherRef}>
              <button
                ref={folderSwitcherTriggerRef}
                type="button"
                aria-expanded={folderSwitcherOpen}
                aria-haspopup="menu"
                aria-controls="study-folder-switcher-menu"
                data-testid="folder-switcher-trigger"
                onClick={() => {
                  setPacingPopoverOpen(false);
                  setFolderSwitcherOpen(!folderSwitcherOpen);
                }}
                className="inline-flex items-center gap-1 sm:gap-1.5 h-11 md:h-9 px-2 sm:px-3 rounded-lg text-xs font-medium bg-card hover:bg-secondary/60 border border-border transition-colors text-foreground cursor-pointer touch-manipulation max-w-[100px] sm:max-w-[220px]"
              >
                <FolderIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="truncate">{getActiveFolderName()}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>

              {folderSwitcherOpen && (
                <div
                  id="study-folder-switcher-menu"
                  role="menu"
                  aria-label="Study folder"
                  data-testid="folder-switcher-menu"
                  className="absolute top-full mt-1.5 left-0 bg-card rounded-xl border border-border py-1.5 min-w-[210px] max-h-64 overflow-y-auto z-50"
                >
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={!activeFolderId}
                    onClick={() => handleFolderSwitch(undefined)}
                    className={`w-full min-h-[44px] md:min-h-0 flex items-center text-left px-3.5 py-2 text-xs hover:bg-secondary/70 transition-colors cursor-pointer touch-manipulation ${
                      !activeFolderId ? 'text-foreground font-semibold bg-secondary/50' : 'text-muted-foreground'
                    }`}
                  >
                    All Words
                  </button>
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={activeFolderId === f.id}
                      onClick={() => handleFolderSwitch(f.id)}
                      className={`w-full min-h-[44px] md:min-h-0 text-left px-3.5 py-2 text-xs hover:bg-secondary/70 transition-colors flex items-center gap-2 cursor-pointer touch-manipulation ${
                        activeFolderId === f.id ? 'text-foreground font-semibold bg-secondary/50' : 'text-muted-foreground'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: f.color }}
                      />
                      <span className="truncate">{f.name}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeFolderId === 'ungrouped'}
                    onClick={() => handleFolderSwitch('ungrouped')}
                    className={`w-full min-h-[44px] md:min-h-0 text-left px-3.5 py-2 text-xs hover:bg-secondary/70 transition-colors flex items-center gap-2 cursor-pointer touch-manipulation ${
                      activeFolderId === 'ungrouped' ? 'text-foreground font-semibold bg-secondary/50' : 'text-muted-foreground'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0 bg-muted-foreground" />
                    <span>Ungrouped</span>
                  </button>
                </div>
              )}
            </div>

            {/* Mode Switcher */}
            <button
              type="button"
              onClick={toggleMode}
              className="inline-flex items-center justify-center gap-1.5 h-11 min-w-[44px] md:h-9 md:min-w-0 px-2.5 sm:px-3 rounded-lg text-xs font-medium bg-card hover:bg-secondary/60 border border-border transition-colors text-foreground cursor-pointer touch-manipulation shrink-0"
              title={currentMode === 'words' ? 'Switch to Sentence Practice' : 'Switch to Word Flashcards'}
            >
              {currentMode === 'words' ? (
                <>
                  <Languages className="h-3.5 w-3.5 text-primary" />
                  <span className="hidden sm:inline">Sentences</span>
                </>
              ) : (
                <>
                  <BookOpen className="h-3.5 w-3.5 text-primary" />
                  <span className="hidden sm:inline">Flashcards</span>
                </>
              )}
            </button>

            {/* Keyboard Shortcuts Toggle */}
            <button
              type="button"
              onClick={toggleShortcuts}
              aria-pressed={shortcutsEnabled}
              aria-label="Keyboard shortcuts"
              title={
                shortcutsEnabled
                  ? 'Single-key shortcuts on (click to turn off)'
                  : 'Single-key shortcuts off (click to turn on)'
              }
              data-testid="btn-toggle-shortcuts"
              className={`inline-flex items-center justify-center gap-1.5 h-11 min-w-[44px] md:h-9 md:min-w-0 px-2.5 sm:px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer touch-manipulation shrink-0 ${
                shortcutsEnabled
                  ? 'bg-card border-primary/45 ring-1 ring-primary/10 text-primary hover:bg-secondary/60'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-secondary/60'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Shortcuts</span>
            </button>
          </div>

          {/* Queue Status Pill & Anchored Session Pacing Popover */}
          {sessionKind === 'practice' ? (
            <div
              className="bg-secondary/80 text-muted-foreground text-[11px] sm:text-[11.5px] font-medium px-2.5 sm:px-3 py-1 rounded-full tabular-nums whitespace-nowrap shrink-0"
              data-testid="queue-status-pill"
            >
              <span className="hidden sm:inline">
                {queue.length} {queueUnit} in queue ·{' '}
                <span data-testid="practice-mode-label">Practice · No schedule change</span>
                {activeReDrillCount > 0 && (
                  <>
                    {' · '}
                    <span className="text-recall-again">{activeReDrillCount} to re-drill</span>
                  </>
                )}
              </span>
              <span className="sm:hidden">
                {queue.length} left · Practice
                {activeReDrillCount > 0 && (
                  <>
                    {' · '}
                    <span className="text-recall-again">{activeReDrillCount} re-drill</span>
                  </>
                )}
              </span>
            </div>
          ) : (
            <div className="relative shrink-0" ref={pacingPopoverRef}>
              <button
                type="button"
                id="queue-pill-btn"
                data-testid="queue-status-pill"
                aria-controls="session-limit-popover"
                aria-expanded={pacingPopoverOpen}
                onClick={() => {
                  setFolderSwitcherOpen(false);
                  setPacingPopoverOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 sm:gap-1.5 h-11 md:h-auto md:py-1 px-2 sm:px-3 rounded-full bg-secondary/80 hover:bg-secondary text-muted-foreground hover:text-foreground text-[11px] sm:text-xs font-medium tabular-nums whitespace-nowrap transition-colors cursor-pointer touch-manipulation"
              >
                <span>
                  {dueInQueue} due · {newInQueue} new
                </span>
                {activeReDrillCount > 0 && (
                  <span className="text-recall-again">· {activeReDrillCount} re-drill</span>
                )}
                <ChevronDown
                  className={`h-3 w-3 text-muted-foreground shrink-0 transition-transform ${
                    pacingPopoverOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {pacingPopoverOpen && (
                <div
                  id="session-limit-popover"
                  role="dialog"
                  aria-label="New words per session"
                  data-testid="pacing-popover"
                  className="absolute right-0 top-full mt-2 w-[264px] max-w-[calc(100vw-2rem)] rounded-xl bg-popover text-popover-foreground border border-border shadow-md p-3.5 z-50"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mb-2.5">
                    New words per session
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="New words per session"
                    className="grid grid-cols-5 gap-1.5 mb-3"
                  >
                    {NEW_WORDS_PER_SESSION_PRESETS.map((preset) => {
                      const isSelected = newWordsLimit === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          data-testid={`new-limit-preset-${preset}`}
                          onClick={() => handleNewWordsLimitChange(preset)}
                          className={`min-h-[40px] md:min-h-0 py-1.5 rounded-full text-xs font-medium tabular-nums transition-colors cursor-pointer touch-manipulation ${
                            isSelected
                              ? 'bg-primary text-primary-foreground shadow-sm'
                              : 'bg-secondary/80 text-muted-foreground hover:text-foreground hover:bg-secondary'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  <div className="pt-2.5 border-t border-border/80 space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                    <p>Interleaved with due reviews</p>
                    {waitingUnstudiedCount > 0 && (
                      <p className="tabular-nums">
                        {waitingUnstudiedCount.toLocaleString()} more unstudied{' '}
                        {waitingUnstudiedCount === 1 ? 'word' : 'words'} waiting in library
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hairline Session Progress Bar */}
        <div
          className="mt-2.5 h-[2px] w-full bg-border/80 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Session progress"
        >
          <div
            className="h-full bg-primary transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {currentMode === 'sentences' ? (
        <div className="flex-1 min-h-0 md:flex-initial w-full max-w-[640px] flex flex-col px-4 md:px-0 md:pb-6">
          <SentencePracticeView
            queue={queue}
            folders={folders}
            isReDrill={isCurrentReDrill}
            sessionKind={sessionKind}
            canRequeue={canRequeueCurrent}
            shortcutsDisabled={Boolean(editingWord || leaveConfirmOpen)}
            characterShortcutsEnabled={shortcutsEnabled}
            onReview={handleRating}
            onSwitchToFlashcards={toggleMode}
            onRefreshQueue={() => fetchQueue(false)}
            onEditWord={(word) => setEditingWord(word)}
            onSpeechError={handleSpeechError}
            onRevealChange={setSentenceIsRevealed}
            restoreRevealedKey={sentenceRestoreKey}
            restoredAttempt={restoredSentenceAttempt}
          />
        </div>
      ) : (
        /* Editorial Flashcard Stage + Bottom Thumb-Zone Action Dock */
        <div className="flex-1 md:flex-initial w-full max-w-[560px] flex flex-col justify-between px-4 md:px-0">
          {/* Direction Selector */}
          <div className="flex items-center justify-start w-full shrink-0 pt-0.5 pb-1 md:pt-0 md:pb-3">
            {/* Mobile compact single-button direction pill (44px touch target) */}
            <button
              type="button"
              data-testid="flashcard-direction-pill"
              onClick={() =>
                handleFlashcardDirectionChange(
                  flashcardDirection === 'word_to_meaning'
                    ? 'meaning_to_word'
                    : 'word_to_meaning'
                )
              }
              aria-label={`Study direction: ${
                flashcardDirection === 'word_to_meaning'
                  ? 'Word to Meaning'
                  : 'Meaning to Word'
              }. Tap to switch`}
              title="Switch study direction"
              className="md:hidden inline-flex items-center min-h-[44px] min-w-[44px] py-1.5 cursor-pointer touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
            >
              <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-secondary/75 hover:bg-secondary border border-border text-xs font-medium text-foreground/85 transition-colors">
                <ArrowLeftRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span>
                  {flashcardDirection === 'word_to_meaning'
                    ? 'Word → Meaning'
                    : 'Meaning → Word'}
                </span>
              </span>
            </button>

            {/* Desktop segmented direction control */}
            <div
              role="tablist"
              aria-label="Study direction"
              data-testid="flashcard-direction-toggle"
              className="hidden md:inline-flex w-auto p-1 bg-secondary/70 rounded-xl border border-border text-xs font-medium"
            >
              <button
                type="button"
                role="tab"
                aria-selected={flashcardDirection === 'word_to_meaning'}
                data-testid="btn-direction-word-to-meaning"
                onClick={() => handleFlashcardDirectionChange('word_to_meaning')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
                  flashcardDirection === 'word_to_meaning'
                    ? 'bg-card text-foreground font-semibold border border-border/80'
                    : 'text-muted-foreground hover:text-foreground border border-transparent'
                }`}
              >
                Word → Meaning
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={flashcardDirection === 'meaning_to_word'}
                data-testid="btn-direction-meaning-to-word"
                onClick={() => handleFlashcardDirectionChange('meaning_to_word')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
                  flashcardDirection === 'meaning_to_word'
                    ? 'bg-card text-foreground font-semibold border border-border/80'
                    : 'text-muted-foreground hover:text-foreground border border-transparent'
                }`}
              >
                Meaning → Word
              </button>
            </div>
          </div>

          {/* Card Stage */}
          <div className="flex-1 md:flex-initial flex flex-col justify-center min-h-[188px] md:min-h-0 pt-1 pb-2.5 md:py-1">
            <div className="relative w-full flex-1 md:flex-initial h-full max-h-[460px] md:max-h-none min-h-[176px] md:min-h-[380px] [perspective:1200px]">
              {/* Subtle Tactile Card Stack Depth */}
              {queue.length > 2 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-7 -bottom-2.5 h-5 rounded-b-2xl bg-card/50 border border-t-0 border-border/60 transition-opacity duration-300"
                />
              )}
              {queue.length > 1 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3.5 -bottom-1.5 h-5 rounded-b-2xl bg-card/85 border border-t-0 border-border/80 transition-opacity duration-300"
                />
              )}

              <div
                className={`relative w-full h-full md:min-h-[380px] [transform-style:preserve-3d] ${
                  isTransitioning ? '' : 'transition-transform duration-300 ease-out'
                } ${isRevealed ? '[transform:rotateY(180deg)]' : ''}`}
              >
                {/* FRONT FACE — Serene, distraction-free recall cue */}
                <div
                  ref={frontFace.ref}
                  aria-hidden={isRevealed}
                  tabIndex={-1}
                  data-testid="flashcard-front"
                  className="absolute inset-0 [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(0deg)] bg-card rounded-2xl border border-border px-5 py-4 sm:px-10 sm:py-8 flex flex-col items-center justify-between text-center cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ pointerEvents: isRevealed ? 'none' : 'auto' }}
                  onClick={() => setIsRevealed(true)}
                >
                  {/* Quiet Metadata Whisper */}
                  <div className="w-full flex items-center justify-between text-xs text-muted-foreground gap-2">
                    <span className="truncate max-w-[55%]">{getWordFolderLabels(currentWord)}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {isCurrentReDrill && (
                        <span
                          className="text-xs font-medium text-recall-again tracking-tight"
                          data-testid="redrill-tag-front"
                        >
                          Re-drill
                        </span>
                      )}
                      <span className="tabular-nums">
                        {currentWord.level} · {getStatusLabel(currentWord.learning_state.mastery)}
                      </span>
                    </div>
                  </div>

                  {/* Primary Recall Cue in Literary Serif */}
                  <div className="flex-1 flex flex-col justify-center items-center w-full py-3 sm:py-6 min-h-0 overflow-y-auto">
                    {flashcardDirection === 'meaning_to_word' ? (
                      <>
                        <h1
                          data-testid="flashcard-front-prompt"
                          className="font-serif text-2xl sm:text-[26px] font-medium tracking-tight text-foreground break-words max-w-[420px] w-full leading-[1.35] select-text"
                        >
                          {currentWord.meaning}
                        </h1>
                        {currentWord.part_of_speech && (
                          <span className="font-serif italic text-sm sm:text-base text-muted-foreground mt-3">
                            {currentWord.part_of_speech}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <h1
                          data-testid="flashcard-front-prompt"
                          className="font-serif text-4xl sm:text-5xl font-medium tracking-tight text-foreground break-words w-full leading-tight select-text"
                        >
                          {currentWord.word}
                        </h1>
                        {currentWord.part_of_speech && (
                          <span className="font-serif italic text-sm sm:text-base text-muted-foreground mt-2.5">
                            {currentWord.part_of_speech}
                          </span>
                        )}
                        {speechSupported && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSpeak('front', currentWord.word);
                            }}
                            aria-label="Pronounce word"
                            aria-pressed={activeSpeechTarget === 'front'}
                            data-speaking={activeSpeechTarget === 'front' ? 'true' : 'false'}
                            title="Pronounce word (A)"
                            data-testid="btn-speak-front"
                            className={`mt-3 inline-flex items-center justify-center h-11 w-11 md:h-9 md:w-9 rounded-full transition-colors cursor-pointer touch-manipulation ${
                              activeSpeechTarget === 'front'
                                ? 'bg-accent text-primary ring-1 ring-inset ring-primary/40'
                                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                            }`}
                          >
                            <Volume2 className="h-4 w-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {/* Subtle Tap Cue */}
                  <div className="text-[11px] text-muted-foreground">
                    Tap card to reveal
                  </div>
                </div>

                {/* BACK FACE — Clean Editorial Meaning & Context */}
                <div
                  ref={setBackFaceRef}
                  aria-hidden={!isRevealed}
                  tabIndex={-1}
                  data-testid="flashcard-back"
                  className="absolute inset-0 [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(180deg)] bg-card rounded-2xl border border-border px-5 py-4 sm:px-10 sm:py-8 flex flex-col items-center text-center overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ pointerEvents: isRevealed ? 'auto' : 'none' }}
                >
                  {/* Word Header */}
                  <div className="w-full flex items-center justify-between border-b border-border pb-2.5 mb-2.5 sm:pb-3 sm:mb-4 shrink-0 gap-2">
                    <div className="flex items-baseline gap-2 min-w-0">
                      {flashcardDirection === 'meaning_to_word' ? (
                        <span className="text-sm font-medium text-muted-foreground truncate select-text">
                          {currentWord.meaning}
                        </span>
                      ) : (
                        <>
                          <span className="font-serif text-lg sm:text-xl font-medium text-foreground truncate select-text">
                            {currentWord.word}
                          </span>
                          {currentWord.part_of_speech && (
                            <span className="font-serif italic text-xs text-muted-foreground shrink-0">
                              {currentWord.part_of_speech}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-0 md:gap-1 shrink-0">
                      {isCurrentReDrill && (
                        <span
                          className="text-xs font-medium text-recall-again tracking-tight mr-1"
                          data-testid="redrill-tag"
                        >
                          Re-drill
                        </span>
                      )}
                      {speechSupported && (
                        <button
                          type="button"
                          onClick={() => handleSpeak('back-word', currentWord.word)}
                          aria-label="Pronounce word"
                          aria-pressed={activeSpeechTarget === 'back-word'}
                          data-speaking={activeSpeechTarget === 'back-word' ? 'true' : 'false'}
                          title="Pronounce word (A)"
                          data-testid="btn-speak-back-word"
                          className={`inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -my-2 md:my-0 rounded-lg transition-colors cursor-pointer touch-manipulation ${
                            activeSpeechTarget === 'back-word'
                              ? 'bg-accent text-primary ring-1 ring-inset ring-primary/40'
                              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                          }`}
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsRevealed(false)}
                        aria-label="Flip card to front"
                        title="Flip to front (Space)"
                        data-testid="btn-flip-back"
                        className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -my-2 md:my-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer touch-manipulation"
                      >
                        <Undo2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingWord(currentWord)}
                        aria-label="Edit word"
                        title="Edit word (E)"
                        data-testid="btn-edit-word"
                        className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -my-2 md:my-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer touch-manipulation"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <span className="ml-1 text-xs font-medium text-muted-foreground">
                        {currentWord.level}
                      </span>
                    </div>
                  </div>

                  {/* Scrollable Reveal Content */}
                  <div
                    data-testid="flashcard-back-scroll"
                    className="flex-1 w-full min-h-0 overflow-y-auto overscroll-contain flex flex-col text-left py-1"
                  >
                    <div className="my-auto space-y-5">
                      {flashcardDirection === 'meaning_to_word' ? (
                        <div className="text-center">
                          <p
                            data-testid="flashcard-back-answer"
                            className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-foreground leading-tight break-words select-text"
                          >
                            {currentWord.word}
                          </p>
                          {currentWord.part_of_speech && (
                            <p className="font-serif italic text-sm text-muted-foreground mt-1.5">
                              {currentWord.part_of_speech}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div>
                          <p
                            data-testid="flashcard-back-answer"
                            className="text-xl sm:text-2xl font-medium text-foreground leading-snug break-words text-center select-text"
                          >
                            {currentWord.meaning}
                          </p>
                        </div>
                      )}

                      {(currentWord.example_sentence || currentWord.example_translation) && (
                        <div className="border-l-2 border-primary/35 pl-4 py-0.5 space-y-1.5">
                          {currentWord.example_sentence && (
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-serif italic text-sm sm:text-base text-foreground leading-relaxed select-text">
                                &ldquo;{currentWord.example_sentence}&rdquo;
                              </p>
                              {speechSupported && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSpeak('back-sentence', currentWord.example_sentence || '')
                                  }
                                  aria-label="Pronounce example sentence"
                                  aria-pressed={activeSpeechTarget === 'back-sentence'}
                                  data-speaking={activeSpeechTarget === 'back-sentence' ? 'true' : 'false'}
                                  title="Pronounce example sentence"
                                  data-testid="btn-speak-back-sentence"
                                  className={`inline-flex items-center justify-center h-11 w-11 md:h-7 md:w-7 -mr-2 -mt-2 md:mr-0 md:mt-0 rounded-lg transition-colors shrink-0 cursor-pointer touch-manipulation ${
                                    activeSpeechTarget === 'back-sentence'
                                      ? 'bg-accent text-primary ring-1 ring-inset ring-primary/40'
                                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                                  }`}
                                >
                                  <Volume2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                          {currentWord.example_translation && (
                            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed select-text">
                              {currentWord.example_translation}
                            </p>
                          )}
                        </div>
                      )}

                      {currentWord.notes && (
                        <div className="rounded-xl bg-secondary/50 px-3.5 py-2.5 text-xs text-muted-foreground leading-relaxed select-text">
                          <span className="font-medium text-foreground">Note: </span>
                          {currentWord.notes}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Thumb-Zone Action Dock */}
          <div className="w-full shrink-0 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:pt-4 md:pb-2 flex flex-col gap-2 md:gap-2.5">
            {!isRevealed ? (
              <div className="flex flex-col items-center gap-2.5">
                <Button
                  ref={showAnswerButtonRef}
                  variant="primary"
                  size="lg"
                  onClick={() => setIsRevealed(true)}
                  className="w-full min-h-[52px] rounded-xl text-sm font-semibold"
                >
                  Show Answer
                </Button>
                <span className="hidden md:inline-block text-xs text-muted-foreground">
                  Press <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">Space</kbd> or <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">Enter</kbd> to flip
                </span>
              </div>
            ) : (
              <SrsRatingBar
                intervalStep={currentWord.learning_state.interval_step}
                canRequeue={canRequeueCurrent}
                isFinalCard={queue.length === 1}
                isReDrill={isCurrentReDrill}
                sessionKind={sessionKind}
                disabled={submitting}
                onRate={handleRating}
                showKeyboardHint={shortcutsEnabled}
              />
            )}
          </div>
        </div>
      )}

      {/* In-Session Word Edit Modal */}
      <Modal
        isOpen={Boolean(editingWord)}
        onClose={() => {
          setIsEditWordDirty(false);
          setEditingWord(null);
        }}
        title="Edit Word"
        scrollable={false}
        hasUnsavedChanges={isEditWordDirty}
      >
        {editingWord && (
          <WordForm
            key={editingWord.id}
            initialData={editingWord}
            onSubmit={handleSaveWordEdit}
            onCancel={() => {
              setIsEditWordDirty(false);
              setEditingWord(null);
            }}
            onDirtyChange={setIsEditWordDirty}
          />
        )}
      </Modal>

      {/* Active-Session Leave Confirmation Bottom Sheet */}
      <StudyLeaveSheet
        isOpen={leaveConfirmOpen}
        reviewedCount={sessionReviews.length}
        activeReDrillCount={activeReDrillCount}
        mode={currentMode}
        action={pendingLeaveAction ?? undefined}
        onKeepStudying={() => setPendingLeaveAction(null)}
        onEndSession={() => {
          void handleConfirmLeaveAction();
        }}
      />

      {undoOverlay}
    </div>
  );
}
