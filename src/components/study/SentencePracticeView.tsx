import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Check,
  RotateCw,
  BookOpen,
} from 'lucide-react';
import {
  WordWithState,
  ReviewRating,
  Folder,
  SentencePracticeDirection,
} from '../../types';
import { getNextIntervalPreviews } from '../../learning/learningEngine';
import { isMobileApp } from '../../platform';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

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

const RATING_CONFIG: Array<{
  rating: ReviewRating;
  label: string;
  keyHint: string;
  className: string;
}> = [
  {
    rating: 'again',
    label: 'Again',
    keyHint: '1',
    className:
      'bg-recall-again/10 text-recall-again border-recall-again/25 hover:bg-recall-again/15 active:bg-recall-again/25',
  },
  {
    rating: 'hard',
    label: 'Hard',
    keyHint: '2',
    className:
      'bg-recall-hard/10 text-recall-hard border-recall-hard/25 hover:bg-recall-hard/15 active:bg-recall-hard/25',
  },
  {
    rating: 'good',
    label: 'Good',
    keyHint: '3',
    className:
      'bg-recall-good/10 text-recall-good border-recall-good/30 hover:bg-recall-good/15 active:bg-recall-good/25',
  },
  {
    rating: 'easy',
    label: 'Easy',
    keyHint: '4',
    className:
      'bg-recall-easy/10 text-recall-easy border-recall-easy/25 hover:bg-recall-easy/15 active:bg-recall-easy/25',
  },
];

interface SentencePracticeViewProps {
  queue: WordWithState[];
  folders: Folder[];
  onReview: (rating: ReviewRating) => Promise<void>;
  onSwitchToFlashcards: () => void;
  onRefreshQueue: () => void;
  defaultRevealed?: boolean;
}

export function SentencePracticeView({
  queue,
  folders,
  onReview,
  onSwitchToFlashcards,
  onRefreshQueue,
  defaultRevealed = false,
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

  const [input, setInput] = useState('');
  const [isRevealed, setIsRevealed] = useState(defaultRevealed);
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const currentWord = queue[0];

  // Reset input, revelation state, and scroll position whenever the active card changes
  useEffect(() => {
    setIsRevealed(false);
    setInput('');
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentWord?.id]);

  // Focus input on desktop when moving to a new word; skip on mobile/touch devices
  useEffect(() => {
    if (!isRevealed && textareaRef.current && shouldAutoFocusSentenceInput()) {
      textareaRef.current.focus();
    }
  }, [isRevealed, currentWord?.id]);

  const handleDirectionChange = (newDirection: SentencePracticeDirection) => {
    setDirection(newDirection);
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

  const handleRatingSubmit = useCallback(
    async (rating: ReviewRating) => {
      if (submitting || queue.length === 0) return;
      setInput('');
      setIsRevealed(false);
      setSubmitting(true);
      try {
        await onReview(rating);
      } catch (err) {
        console.error('Failed to submit sentence review:', err);
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, queue.length, onReview]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isRevealed && !submitting && queue.length > 0) {
        if (e.key === '1') {
          e.preventDefault();
          handleRatingSubmit('again');
        } else if (e.key === '2') {
          e.preventDefault();
          handleRatingSubmit('hard');
        } else if (e.key === '3') {
          e.preventDefault();
          handleRatingSubmit('good');
        } else if (e.key === '4') {
          e.preventDefault();
          handleRatingSubmit('easy');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRevealed, submitting, queue.length, handleRatingSubmit]);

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
      <div className="py-12 sm:py-20 flex flex-col items-center justify-center text-center max-w-lg mx-auto w-full">
        <Card className="w-full p-7 sm:p-8 space-y-6">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>

          <div className="space-y-2">
            <h2 className="font-serif text-2xl font-medium tracking-tight text-foreground">
              Sentence Practice Complete!
            </h2>
            <p className="text-sm text-muted-foreground">
              No sentence practice cards due in this queue. Words require both an example sentence and translation.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              className="w-full sm:w-auto min-h-[48px] sm:min-h-0 gap-2"
              onClick={onSwitchToFlashcards}
            >
              <BookOpen className="h-4 w-4" />
              <span>Word Flashcards</span>
            </Button>
            <Button
              variant="outline"
              className="w-full sm:w-auto min-h-[48px] sm:min-h-0 gap-2"
              onClick={onRefreshQueue}
            >
              <RotateCw className="h-4 w-4" />
              <span>Check Again</span>
            </Button>
          </div>
        </Card>
      </div>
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

  const intervalPreviews = getNextIntervalPreviews(
    currentWord.learning_state.sentence_interval_step ?? currentWord.learning_state.interval_step
  );

  return (
    <div className="flex flex-col items-center w-full max-w-[640px] mx-auto space-y-3 sm:space-y-4">
      {/* Direction Selector */}
      <div className="flex items-center justify-between w-full">
        <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto p-1 bg-secondary/70 rounded-xl border border-border text-xs font-medium">
          <button
            type="button"
            onClick={() => handleDirectionChange('sentence_to_translation')}
            className={`px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
              direction === 'sentence_to_translation'
                ? 'bg-card text-foreground font-semibold border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent'
            }`}
          >
            Sentence → Translation
          </button>
          <button
            type="button"
            onClick={() => handleDirectionChange('translation_to_sentence')}
            className={`px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation ${
              direction === 'translation_to_sentence'
                ? 'bg-card text-foreground font-semibold border border-border/80'
                : 'text-muted-foreground hover:text-foreground border border-transparent'
            }`}
          >
            Translation → Sentence
          </button>
        </div>
      </div>

      {/* Main Prompt Card */}
      <Card className="w-full p-4 sm:p-8 space-y-3.5 sm:space-y-5">
        {/* Card Header */}
        <div className="flex items-center justify-between text-xs text-muted-foreground border-b border-border pb-2.5 sm:pb-3">
          <span className="truncate max-w-[55%]">{getWordFolderLabels(currentWord)}</span>
          <span className="shrink-0 tabular-nums">
            {currentWord.level} · {getStatusLabel(currentWord.learning_state.sentence_mastery ?? currentWord.learning_state.mastery)}
          </span>
        </div>

        {/* Prompt Content */}
        <div className="space-y-2 sm:space-y-3 py-0.5 sm:py-1 text-left">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="uppercase tracking-[0.12em] text-muted-foreground font-medium">
              {direction === 'sentence_to_translation' ? 'Translate Sentence' : 'Write Sentence'}
            </span>
            {!(direction === 'translation_to_sentence' && !isRevealed) && (
              <span className="text-muted-foreground">
                Target:{' '}
                <strong className="font-serif font-medium text-foreground text-sm select-text">
                  {currentWord.word}
                </strong>
                {currentWord.part_of_speech && (
                  <span className="font-serif italic ml-1">({currentWord.part_of_speech})</span>
                )}
              </span>
            )}
          </div>

          <p className="font-serif text-xl sm:text-2xl text-foreground leading-relaxed select-text">
            &ldquo;{promptSentence}&rdquo;
          </p>
        </div>

        {/* Input & Check Block */}
        {!isRevealed ? (
          <div className="space-y-3.5 pt-1">
            <textarea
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
              placeholder={
                direction === 'sentence_to_translation'
                  ? 'Write your translation...'
                  : 'Write the sentence in English...'
              }
              className="w-full rounded-xl border border-input bg-background px-4 py-3 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary transition-colors resize-none"
            />

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground hidden sm:inline-block">
                Press <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">Enter</kbd> to check
              </span>
              <Button
                variant="primary"
                size="lg"
                onClick={handleReveal}
                className="w-full sm:w-auto min-h-[50px] sm:min-h-[44px] rounded-xl px-6 font-semibold gap-1.5 ml-auto"
              >
                <span>Check Answer</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ) : (
          /* Revealed Comparison State */
          <div className="space-y-3.5 sm:space-y-5 pt-3.5 sm:pt-4 border-t border-border">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-left">
              <div className="p-3 sm:p-4 rounded-xl bg-recall-good/10 border border-recall-good/25 space-y-1.5">
                <div className="flex items-center gap-1.5 text-recall-good text-xs font-semibold">
                  <Check className="h-3.5 w-3.5" />
                  <span>Reference</span>
                </div>
                <p className="font-serif text-base text-foreground leading-relaxed select-text">
                  {referenceAnswer}
                </p>
              </div>

              <div className="p-3 sm:p-4 rounded-xl bg-secondary/50 border border-border space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">
                  Your Answer
                </div>
                <p className="text-sm sm:text-base text-foreground break-words leading-relaxed select-text">
                  {input.trim() ? input : <span className="text-muted-foreground italic">(No text entered)</span>}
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

            {/* SRS Self-Assessment Buttons */}
            <div className="space-y-2 sm:space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 w-full">
                {RATING_CONFIG.map(({ rating, label, keyHint, className }) => (
                  <button
                    key={rating}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRatingSubmit(rating)}
                    className={`relative flex flex-col items-center justify-center min-h-[54px] py-2 px-3 rounded-xl border transition-colors cursor-pointer touch-manipulation disabled:opacity-50 ${className}`}
                  >
                    <span className="font-semibold text-sm leading-tight">{label}</span>
                    <span className="text-[11px] opacity-90 mt-0.5 tabular-nums">
                      {intervalPreviews[rating]}
                    </span>
                    <span className="hidden sm:inline-block absolute top-1.5 right-2 text-[10px] opacity-75 font-mono">
                      {keyHint}
                    </span>
                  </button>
                ))}
              </div>
              <p className="hidden md:block text-center text-xs text-muted-foreground">
                Rate recall with keys <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">1</kbd>–<kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">4</kbd>
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
