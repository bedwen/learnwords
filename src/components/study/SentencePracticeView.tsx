import React, { useState, useEffect, useRef, useCallback, useMemo, useId } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Lightbulb,
  Pencil,
  Volume2,
} from 'lucide-react';
import {
  WordWithState,
  ReviewRating,
  Folder,
  SentencePracticeDirection,
  StudySessionKind,
} from '../../types';
import { isMobileApp } from '../../platform';
import { isSpeechSupported, speakText, stopSpeech } from '../../lib/speech';
import { diffSentenceWords, containsTargetWord } from '../../learning/sentenceDiff';
import {
  buildSentenceHints,
  formatHintUsageSummary,
  getNextHintButtonLabel,
} from '../../learning/sentenceHints';
import type { SentenceAttemptSnapshot } from '../../learning/studySession';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SrsRatingBar } from './SrsRatingBar';
import { StudyEmptyState } from './StudyEmptyState';

const DIRECTION_STORAGE_KEY = 'learnwords_sentence_direction';

/**
 * Auto-focus the sentence input on desktop/fine-pointer devices, but skip on
 * Capacitor mobile builds and coarse-pointer touch browsers so the virtual
 * keyboard does not pop up unsolicited when a new card mounts.
 */
export function shouldAutoFocusSentenceInput(): boolean {
  if (isMobileApp()) {
    return false;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return false;
  }
  return true;
}
export interface SentenceKeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export interface SentenceKeyContext {
  isTextInput: boolean;
  isPracticeTextarea: boolean;
  isRevealed: boolean;
  submitting: boolean;
  hasWord: boolean;
  direction: SentencePracticeDirection;
  canShowMoreHints: boolean;
  isPracticeMode?: boolean;
  shortcutsDisabled?: boolean;
  characterShortcutsEnabled?: boolean;
  speechSupported?: boolean;
}

export type SentenceKeyAction =
  | { type: 'hint'; preventDefault: boolean }
  | { type: 'speak'; preventDefault: boolean }
  | { type: 'edit'; preventDefault: boolean }
  | { type: 'rate'; rating: ReviewRating; preventDefault: boolean }
  | null;

/**
 * Pure keyboard shortcut resolver for SentencePracticeView.
 * - Alt+H reveals hints before reveal in Translation -> Sentence mode (including inside the textarea).
 * - Plain H reveals hints before reveal when focus is outside text inputs.
 * - Rating keys 1-4 ignore events when Ctrl, Meta/Cmd, or Alt modifiers are active.
 */
export function resolveSentenceKeyAction(
  e: SentenceKeyEventLike,
  ctx: SentenceKeyContext
): SentenceKeyAction {
  if (ctx.shortcutsDisabled || !ctx.hasWord) return null;

  const isAltH =
    e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    (e.key.toLowerCase() === 'h' || e.code === 'KeyH');

  if (
    isAltH &&
    !ctx.isRevealed &&
    ctx.direction === 'translation_to_sentence' &&
    ctx.canShowMoreHints &&
    (!ctx.isTextInput || ctx.isPracticeTextarea)
  ) {
    return { type: 'hint', preventDefault: true };
  }

  if (ctx.isTextInput) {
    return null;
  }

  if (e.ctrlKey || e.metaKey || e.altKey) {
    return null;
  }

  if (ctx.characterShortcutsEnabled === false) {
    return null;
  }

  const lowerKey = e.key.toLowerCase();

  if (
    !ctx.isRevealed &&
    ctx.direction === 'translation_to_sentence' &&
    ctx.canShowMoreHints &&
    lowerKey === 'h'
  ) {
    return { type: 'hint', preventDefault: true };
  }

  if (lowerKey === 'a' && ctx.speechSupported !== false) {
    return { type: 'speak', preventDefault: true };
  }

  if (lowerKey === 'e') {
    return { type: 'edit', preventDefault: true };
  }

  if (ctx.isRevealed && !ctx.submitting) {
    if (ctx.isPracticeMode) {
      if (e.key === '1') return { type: 'rate', rating: 'again', preventDefault: true };
      if (e.key === '2') return { type: 'rate', rating: 'good', preventDefault: true };
      return null;
    }
    if (e.key === '1') return { type: 'rate', rating: 'again', preventDefault: true };
    if (e.key === '2') return { type: 'rate', rating: 'hard', preventDefault: true };
    if (e.key === '3') return { type: 'rate', rating: 'good', preventDefault: true };
    if (e.key === '4') return { type: 'rate', rating: 'easy', preventDefault: true };
  }

  return null;
}

interface SentencePracticeViewProps {
  queue: WordWithState[];
  folders: Folder[];
  isReDrill?: boolean;
  sessionKind?: StudySessionKind;
  canRequeue?: boolean;
  onReview: (rating: ReviewRating, sentenceAttempt?: SentenceAttemptSnapshot) => Promise<void>;
  onSwitchToFlashcards: () => void;
  onRefreshQueue: () => void;
  onEditWord?: (word: WordWithState) => void;
  onSpeechError?: (message: string) => void;
  onRevealChange?: (revealed: boolean) => void;
  defaultRevealed?: boolean;
  restoreRevealedKey?: number;
  restoredAttempt?: SentenceAttemptSnapshot | null;
  shortcutsDisabled?: boolean;
  characterShortcutsEnabled?: boolean;
}

export function SentencePracticeView({
  queue,
  folders,
  isReDrill = false,
  sessionKind = 'scheduled',
  canRequeue = true,
  onReview,
  onSwitchToFlashcards,
  onRefreshQueue,
  onEditWord,
  onSpeechError,
  onRevealChange,
  defaultRevealed = false,
  restoreRevealedKey = 0,
  restoredAttempt = null,
  shortcutsDisabled = false,
  characterShortcutsEnabled = true,
}: SentencePracticeViewProps) {
  const [direction, setDirection] = useState<SentencePracticeDirection>(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(DIRECTION_STORAGE_KEY);
        if (saved === 'translation_to_sentence' || saved === 'sentence_to_translation') {
          return saved;
        }
      }
    } catch {
      // Ignore storage access errors in restricted or test environments
    }
    return 'sentence_to_translation';
  });

  const hasInitialRestoredAttempt = Boolean(
    restoredAttempt && (restoreRevealedKey > 0 || defaultRevealed)
  );
  const [input, setInput] = useState(() =>
    hasInitialRestoredAttempt && restoredAttempt ? restoredAttempt.input : ''
  );
  const [isRevealed, setIsRevealed] = useState(
    () => defaultRevealed || hasInitialRestoredAttempt
  );
  const [hintLevel, setHintLevel] = useState(() =>
    hasInitialRestoredAttempt && restoredAttempt ? restoredAttempt.hintLevel : 0
  );
  const [submitting, setSubmitting] = useState(false);
  const [activeSpeechTarget, setActiveSpeechTarget] = useState<'prompt' | 'reference' | null>(null);
  const speechSupported = isSpeechSupported();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cardBodyScrollRef = useRef<HTMLDivElement>(null);
  const answerInputId = useId();

  const handleSpeak = useCallback(
    (target: 'prompt' | 'reference', text: string, lang: string | null) => {
      if (!isSpeechSupported()) return;
      const started = speakText(text, {
        lang,
        onStart: () => setActiveSpeechTarget(target),
        onEnd: () => setActiveSpeechTarget((current) => (current === target ? null : current)),
        onError: () => {
          setActiveSpeechTarget((current) => (current === target ? null : current));
          onSpeechError?.('Pronunciation audio is unavailable on this device.');
        },
      });
      if (!started) {
        setActiveSpeechTarget(null);
        onSpeechError?.('Pronunciation audio is unavailable on this device.');
      }
    },
    [onSpeechError]
  );
  const lastRestoreKeyRef = useRef(
    hasInitialRestoredAttempt ? restoreRevealedKey - 1 : restoreRevealedKey
  );
  const restoredAttemptRef = useRef(restoredAttempt);
  restoredAttemptRef.current = restoredAttempt;

  const currentWord = queue[0];
  const hintSteps = useMemo(
    () => buildSentenceHints(currentWord),
    [currentWord?.word, currentWord?.part_of_speech]
  );

  // Stop any active speech when unmounting
  useEffect(() => () => stopSpeech(), []);

  // Report reveal state to parent so shared mobile overlays can clear the two-row rating bar
  useEffect(() => {
    onRevealChange?.(isRevealed);
  }, [isRevealed, onRevealChange]);

  // Reset input, hint, revelation state, and scroll position whenever the active card or direction changes
  useEffect(() => {
    stopSpeech();
    if (restoreRevealedKey !== lastRestoreKeyRef.current) {
      lastRestoreKeyRef.current = restoreRevealedKey;
      const attempt = restoredAttemptRef.current;
      setIsRevealed(true);
      setInput(attempt?.input ?? '');
      setHintLevel(attempt?.hintLevel ?? 0);
    } else {
      setIsRevealed(false);
      setInput('');
      setHintLevel(0);
    }
    if (cardBodyScrollRef.current) {
      cardBodyScrollRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentWord?.id, direction, restoreRevealedKey]);

  // Focus input on desktop when moving to a new word; skip on mobile/touch devices
  useEffect(() => {
    if (!isRevealed && textareaRef.current && shouldAutoFocusSentenceInput()) {
      textareaRef.current.focus();
    }
  }, [isRevealed, currentWord?.id]);

  const handleDirectionChange = (newDirection: SentencePracticeDirection) => {
    setDirection(newDirection);
    setHintLevel(0);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(DIRECTION_STORAGE_KEY, newDirection);
      }
    } catch {
      // Ignore storage access errors
    }
  };

  const handleReveal = useCallback(() => {
    if (isRevealed || queue.length === 0) return;
    setIsRevealed(true);
  }, [isRevealed, queue.length]);

  const handleShowHint = useCallback(() => {
    setHintLevel((prev) => (prev < hintSteps.length ? prev + 1 : prev));
  }, [hintSteps.length]);

  const handleRatingSubmit = useCallback(
    async (rating: ReviewRating) => {
      if (submitting || queue.length === 0) return;
      const attempt: SentenceAttemptSnapshot = { input, hintLevel };
      setInput('');
      setIsRevealed(false);
      setHintLevel(0);
      setSubmitting(true);
      try {
        await onReview(rating, attempt);
      } catch (err) {
        console.error('Failed to submit sentence review:', err);
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, queue.length, onReview, input, hintLevel]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (shortcutsDisabled) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isTextInput =
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || Boolean(target?.isContentEditable);
      const isPracticeTextarea = target !== null && target === textareaRef.current;

      const action = resolveSentenceKeyAction(e, {
        isTextInput,
        isPracticeTextarea,
        isRevealed,
        submitting,
        hasWord: Boolean(currentWord && queue.length > 0),
        direction,
        canShowMoreHints: hintLevel < hintSteps.length,
        isPracticeMode: isReDrill || sessionKind === 'practice',
        shortcutsDisabled,
        characterShortcutsEnabled,
        speechSupported: isSpeechSupported(),
      });

      if (!action) return;

      if (action.type === 'edit') {
        if (currentWord && onEditWord) {
          if (action.preventDefault) {
            e.preventDefault();
          }
          onEditWord(currentWord);
        }
        return;
      }

      if (action.preventDefault) {
        e.preventDefault();
      }

      if (action.type === 'hint') {
        handleShowHint();
        return;
      }

      if (action.type === 'speak' && currentWord) {
        if (direction === 'sentence_to_translation' && currentWord.example_sentence) {
          handleSpeak('prompt', currentWord.example_sentence, 'en-US');
        } else if (isRevealed && currentWord.example_sentence) {
          handleSpeak('reference', currentWord.example_sentence, 'en-US');
        } else if (currentWord.example_translation) {
          handleSpeak('prompt', currentWord.example_translation, null);
        }
        return;
      }

      if (action.type === 'rate') {
        handleRatingSubmit(action.rating);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isRevealed,
    submitting,
    queue.length,
    handleRatingSubmit,
    handleShowHint,
    handleSpeak,
    currentWord,
    direction,
    hintLevel,
    hintSteps.length,
    isReDrill,
    sessionKind,
    shortcutsDisabled,
    characterShortcutsEnabled,
    onEditWord,
  ]);

  const getWordFolderLabels = (word: WordWithState): string => {
    if (!word.folderIds || word.folderIds.length === 0) {
      return 'Ungrouped';
    }
    return word.folderIds
      .map((id) => folders.find((f) => f.id === id)?.name || 'Unknown')
      .join(', ');
  };

  const getStatusLabel = (mastery: number) => {
    const statuses = ['New', 'Learning', 'Familiar', 'Strong', 'Mastered'];
    return statuses[mastery] || 'New';
  };

  if (queue.length === 0) {
    return (
      <StudyEmptyState
        mode="sentences"
        description="No sentence practice cards due in this queue. Words require both an example sentence and translation."
        onPracticeAll={onRefreshQueue}
        practiceAllLabel="Check Again"
        onToggleMode={onSwitchToFlashcards}
      />
    );
  }

  const promptSentence =
    direction === 'sentence_to_translation'
      ? currentWord.example_sentence
      : currentWord.example_translation;

  const referenceAnswer =
    direction === 'sentence_to_translation'
      ? currentWord.example_translation
      : currentWord.example_sentence;

  const sentenceIntervalStep =
    currentWord.learning_state.sentence_interval_step ?? currentWord.learning_state.interval_step;

  const revealedHints = hintSteps.slice(0, hintLevel);
  const posHint = revealedHints.find((step) => step.kind === 'part_of_speech');
  const maskedHint = revealedHints.find((step) => step.kind === 'masked_word');
  const targetWordHint = revealedHints.find((step) => step.kind === 'target_word');
  const nextHintLabel = getNextHintButtonLabel(hintSteps, hintLevel);

  const hasUserInput = input.trim().length > 0;
  const sentenceDiff =
    isRevealed && direction === 'translation_to_sentence' && hasUserInput && referenceAnswer
      ? diffSentenceWords(referenceAnswer, input)
      : null;
  const hintUsageSummary = isRevealed ? formatHintUsageSummary(hintSteps, hintLevel) : null;
  const targetWordUsed =
    isRevealed && direction === 'translation_to_sentence'
      ? containsTargetWord(input, currentWord.word)
      : false;

  return (
    <div className="flex-1 min-h-0 md:flex-initial flex flex-col w-full max-w-[640px] mx-auto">
      {/* Direction Selector */}
      <div className="flex items-center justify-start w-full shrink-0 pt-0.5 pb-1 md:pt-0 md:pb-3">
        {/* Mobile compact single-button direction pill (44px touch target) */}
        <button
          type="button"
          data-testid="sentence-direction-pill"
          onClick={() =>
            handleDirectionChange(
              direction === 'sentence_to_translation'
                ? 'translation_to_sentence'
                : 'sentence_to_translation'
            )
          }
          aria-label={`Practice direction: ${
            direction === 'sentence_to_translation'
              ? 'Sentence to Translation'
              : 'Translation to Sentence'
          }. Tap to switch`}
          title="Switch practice direction"
          className="md:hidden inline-flex items-center min-h-[44px] min-w-[44px] py-1.5 cursor-pointer touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
        >
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-secondary/75 hover:bg-secondary border border-border text-xs font-medium text-foreground/85 transition-colors">
            <ArrowLeftRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span>
              {direction === 'sentence_to_translation'
                ? 'Sentence → Translation'
                : 'Translation → Sentence'}
            </span>
          </span>
        </button>

        {/* Desktop segmented direction control */}
        <div
          role="group"
          aria-label="Sentence practice direction"
          data-testid="sentence-direction-toggle"
          className="hidden md:inline-flex w-auto p-1 bg-secondary/70 rounded-xl border border-border text-xs font-medium"
        >
          <button
            type="button"
            aria-pressed={direction === 'sentence_to_translation'}
            data-testid="btn-direction-sentence-to-translation"
            onClick={() => handleDirectionChange('sentence_to_translation')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
              direction === 'sentence_to_translation'
                ? 'bg-card text-foreground font-semibold border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent'
            }`}
          >
            Sentence → Translation
          </button>
          <button
            type="button"
            aria-pressed={direction === 'translation_to_sentence'}
            data-testid="btn-direction-translation-to-sentence"
            onClick={() => handleDirectionChange('translation_to_sentence')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
              direction === 'translation_to_sentence'
                ? 'bg-card text-foreground font-semibold border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent'
            }`}
          >
            Translation → Sentence
          </button>
        </div>
      </div>

      {/* Main Prompt / Comparison Card Stage */}
      <div className="flex-1 min-h-0 md:flex-initial flex flex-col w-full pb-2 md:pb-0">
        <Card className="w-full flex flex-col max-h-full md:max-h-none overflow-hidden md:overflow-visible">
          {/* Card Header (pinned inside card on mobile) */}
          <div className="shrink-0 flex items-center justify-between text-xs text-muted-foreground border-b border-border px-4 pt-3.5 pb-2.5 sm:px-8 sm:pt-7 sm:pb-3 gap-2">
            <span className="truncate max-w-[55%]">{getWordFolderLabels(currentWord)}</span>
            <div className="flex items-center gap-2 shrink-0">
              {isReDrill && (
                <span
                  className="text-xs font-medium text-recall-again tracking-tight"
                  data-testid="redrill-tag"
                >
                  Re-drill
                </span>
              )}
              {onEditWord && (
                <button
                  type="button"
                  onClick={() => onEditWord(currentWord)}
                  aria-label="Edit word"
                  title="Edit word (E)"
                  data-testid="btn-edit-word"
                  className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -my-2 md:my-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer touch-manipulation"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <span className="tabular-nums">
                {currentWord.level} · {getStatusLabel(currentWord.learning_state.sentence_mastery ?? currentWord.learning_state.mastery)}
              </span>
            </div>
          </div>

          {/* Scrollable Card Body on mobile */}
          <div
            ref={cardBodyScrollRef}
            data-testid="sentence-card-scroll"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain md:overflow-visible px-4 pt-3 pb-3.5 sm:px-8 sm:pt-4 sm:pb-7 space-y-3.5 sm:space-y-5"
          >
            {/* Prompt Content */}
            <div className="space-y-2 sm:space-y-3 py-0.5 sm:py-1 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="uppercase tracking-[0.12em] text-muted-foreground font-medium">
              {direction === 'sentence_to_translation' ? 'Translate Sentence' : 'Write Sentence'}
            </span>
            {direction === 'sentence_to_translation' || isRevealed ? (
              <span className="text-muted-foreground">
                Target:{' '}
                <strong className="font-serif font-medium text-foreground text-sm select-text">
                  {currentWord.word}
                </strong>
                {currentWord.part_of_speech && (
                  <span className="font-serif italic ml-1">({currentWord.part_of_speech})</span>
                )}
              </span>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2" data-testid="sentence-hint-controls">
                {posHint && (
                  <span
                    className="text-muted-foreground font-serif italic"
                    data-testid="sentence-hint-pos"
                  >
                    {posHint.value}
                  </span>
                )}
                {maskedHint && !targetWordHint && (
                  <span
                    className="text-foreground font-mono text-xs tracking-wider select-text"
                    data-testid="sentence-hint-masked"
                  >
                    {posHint ? '· ' : ''}
                    {maskedHint.value}
                  </span>
                )}
                {targetWordHint ? (
                  <span className="text-muted-foreground" data-testid="sentence-hint-word">
                    {posHint ? '· ' : ''}Target:{' '}
                    <strong className="font-serif font-medium text-foreground text-sm select-text">
                      {targetWordHint.value}
                    </strong>
                  </span>
                ) : (
                  nextHintLabel && (
                    <button
                      type="button"
                      onClick={handleShowHint}
                      data-testid="btn-show-hint"
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/70 border border-border/80 transition-colors cursor-pointer touch-manipulation"
                    >
                      <Lightbulb className="h-3.5 w-3.5 shrink-0" />
                      <span>{nextHintLabel}</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          <div className="flex items-start justify-between gap-2">
            <p className="font-serif text-xl sm:text-2xl text-foreground leading-relaxed select-text">
              &ldquo;{promptSentence}&rdquo;
            </p>
            {speechSupported && promptSentence && (
              <button
                type="button"
                onClick={() =>
                  handleSpeak(
                    'prompt',
                    promptSentence,
                    direction === 'sentence_to_translation' ? 'en-US' : null
                  )
                }
                aria-label="Pronounce prompt sentence"
                aria-pressed={activeSpeechTarget === 'prompt'}
                data-speaking={activeSpeechTarget === 'prompt' ? 'true' : 'false'}
                title="Pronounce sentence (A)"
                data-testid="btn-speak-prompt"
                className={`inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -mr-2 -mt-1 md:mr-0 md:mt-0.5 rounded-lg transition-colors shrink-0 cursor-pointer touch-manipulation ${
                  activeSpeechTarget === 'prompt'
                    ? 'bg-accent text-primary ring-1 ring-inset ring-primary/40'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                }`}
              >
                <Volume2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Input Block */}
        {!isRevealed ? (
          <div className="pt-1">
            <label htmlFor={answerInputId} className="sr-only">
              {direction === 'sentence_to_translation'
                ? 'Your translation of the sentence'
                : 'Write the sentence from memory'}
            </label>
            <textarea
              id={answerInputId}
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleReveal();
                }
              }}
              rows={3}
              spellCheck={false}
              autoCorrect="off"
              autoComplete="off"
              autoCapitalize="off"
              enterKeyHint="done"
              placeholder={
                direction === 'sentence_to_translation'
                  ? 'Write your translation...'
                  : 'Write the sentence from memory...'
              }
              className="w-full rounded-xl border border-input bg-background px-4 py-3 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary transition-colors resize-none"
            />
          </div>
        ) : (
          /* Revealed Comparison State */
          <div className="space-y-3.5 sm:space-y-5 pt-3.5 sm:pt-4 border-t border-border">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-left">
              <div className="p-3 sm:p-4 rounded-xl bg-recall-good/10 border border-recall-good/25 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-recall-good text-xs font-semibold">
                    <Check className="h-3.5 w-3.5" />
                    <span>Reference</span>
                  </div>
                  {speechSupported && referenceAnswer && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSpeak(
                          'reference',
                          referenceAnswer,
                          direction === 'translation_to_sentence' ? 'en-US' : null
                        )
                      }
                      aria-label="Pronounce reference sentence"
                      aria-pressed={activeSpeechTarget === 'reference'}
                      data-speaking={activeSpeechTarget === 'reference' ? 'true' : 'false'}
                      title="Pronounce reference"
                      data-testid="btn-speak-reference"
                      className={`inline-flex items-center justify-center h-11 w-11 md:h-7 md:w-7 -mr-2 -my-2 md:mr-0 md:my-0 rounded-lg transition-colors shrink-0 cursor-pointer touch-manipulation ${
                        activeSpeechTarget === 'reference'
                          ? 'bg-accent text-primary ring-1 ring-inset ring-primary/40'
                          : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p
                  className="font-serif text-base text-foreground leading-relaxed select-text"
                  data-testid="reference-answer-text"
                >
                  {sentenceDiff
                    ? sentenceDiff.referenceSpans.map((span, idx) => (
                        <React.Fragment key={idx}>
                          {idx > 0 ? ' ' : ''}
                          {span.status === 'missing' ? (
                            <span
                              data-diff="missing"
                              className="bg-recall-good/20 text-foreground underline decoration-recall-good/60 decoration-1 underline-offset-[3px] px-1 py-0.5 rounded"
                            >
                              {span.text}
                            </span>
                          ) : (
                            span.text
                          )}
                        </React.Fragment>
                      ))
                    : referenceAnswer}
                </p>
              </div>

              <div className="p-3 sm:p-4 rounded-xl bg-secondary/50 border border-border space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-muted-foreground">Your Answer</span>
                  {direction === 'translation_to_sentence' ? (
                    <span
                      data-testid="target-word-status"
                      data-status={targetWordUsed ? 'present' : 'missing'}
                      className={`font-medium ${
                        targetWordUsed ? 'text-recall-good' : 'text-recall-hard'
                      }`}
                    >
                      {targetWordUsed ? 'Target word used' : 'Target word missing'}
                    </span>
                  ) : (
                    <span
                      data-testid="compare-meaning-cue"
                      className="text-[11px] text-muted-foreground"
                    >
                      Compare meaning
                    </span>
                  )}
                </div>
                <p
                  className="text-sm sm:text-base text-foreground break-words leading-relaxed select-text"
                  data-testid="user-answer-text"
                >
                  {hasUserInput ? (
                    sentenceDiff ? (
                      sentenceDiff.answerSpans.map((span, idx) => (
                        <React.Fragment key={idx}>
                          {idx > 0 ? ' ' : ''}
                          {span.status === 'extra' ? (
                            <span
                              data-diff="extra"
                              className="bg-secondary text-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-[3px] px-1 py-0.5 rounded"
                            >
                              {span.text}
                            </span>
                          ) : (
                            span.text
                          )}
                        </React.Fragment>
                      ))
                    ) : (
                      input
                    )
                  ) : (
                    <span className="text-muted-foreground italic">(No text entered)</span>
                  )}
                </p>
              </div>
            </div>

            {/* Target Word Details */}
            <div className="p-3 sm:p-3.5 rounded-xl bg-secondary/40 border border-border/70 text-left flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5 text-xs">
              <div>
                <strong className="font-serif font-medium text-foreground text-sm mr-2 select-text">
                  {currentWord.word}
                </strong>
                <span className="text-muted-foreground select-text">{currentWord.meaning}</span>
              </div>
              {currentWord.notes && (
                <div className="text-muted-foreground select-text">
                  <span className="font-medium text-foreground">Note:</span> {currentWord.notes}
                </div>
              )}
            </div>

            {/* Hint Calibration Cue */}
            {hintUsageSummary && (
              <div
                data-testid="hint-calibration-cue"
                className="flex items-center justify-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground text-center"
              >
                <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{hintUsageSummary}</span>
              </div>
            )}
          </div>
        )}
          </div>
        </Card>
      </div>

      {/* Bottom Thumb-Zone Action Dock */}
      <div
        data-testid="sentence-action-dock"
        className="w-full shrink-0 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:pt-4 md:pb-2 flex flex-col gap-2 md:gap-2.5"
      >
        {!isRevealed ? (
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 md:gap-3">
            <span className="text-xs text-muted-foreground hidden md:inline-flex items-center gap-1.5">
              <span>
                Press <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">Enter</kbd> to check
              </span>
              {direction === 'translation_to_sentence' && hintLevel < hintSteps.length && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="desktop-hint-shortcut">
                    <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">Alt+H</kbd> for hint
                  </span>
                </>
              )}
            </span>
            <Button
              variant="primary"
              size="lg"
              onClick={handleReveal}
              className="w-full md:w-auto min-h-[52px] md:min-h-[44px] rounded-xl px-6 font-semibold gap-1.5 md:ml-auto"
            >
              <span>Check Answer</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <SrsRatingBar
            intervalStep={sentenceIntervalStep}
            canRequeue={canRequeue && queue.length > 1}
            isFinalCard={queue.length === 1}
            isReDrill={isReDrill}
            sessionKind={sessionKind}
            disabled={submitting}
            onRate={handleRatingSubmit}
            showKeyboardHint={characterShortcutsEnabled}
          />
        )}
      </div>
    </div>
  );
}
