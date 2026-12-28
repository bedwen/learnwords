import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, Folder as FolderIcon, MessageSquareText } from 'lucide-react';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { useModalDismiss } from '../ui/Modal';
import { WordWithState, CEFRLevel, Folder } from '../../types';
import { getFolders } from '../../api/folders';
import { isSentencePracticeReady } from './WordsTable';

export interface WordFormSubmitOptions {
  keepOpen?: boolean;
}

export interface WordFormSnapshot {
  word: string;
  meaning: string;
  level: CEFRLevel;
  partOfSpeech: string;
  exampleSentence: string;
  exampleTranslation: string;
  notes: string;
  selectedFolderIds: string[];
}

function areStringSetsEqual(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

export function buildWordFormBaseline(
  initialData?: WordWithState,
  preSelectedFolderIds?: string[]
): WordFormSnapshot {
  return {
    word: initialData?.word || '',
    meaning: initialData?.meaning || '',
    level: initialData?.level || 'B1',
    partOfSpeech: initialData?.part_of_speech || '',
    exampleSentence: initialData?.example_sentence || '',
    exampleTranslation: initialData?.example_translation || '',
    notes: initialData?.notes || '',
    selectedFolderIds: [...(initialData?.folderIds || preSelectedFolderIds || [])],
  };
}

export function isWordFormDirty(
  current: WordFormSnapshot,
  baseline: WordFormSnapshot
): boolean {
  return (
    current.word !== baseline.word ||
    current.meaning !== baseline.meaning ||
    current.level !== baseline.level ||
    current.partOfSpeech !== baseline.partOfSpeech ||
    current.exampleSentence !== baseline.exampleSentence ||
    current.exampleTranslation !== baseline.exampleTranslation ||
    current.notes !== baseline.notes ||
    !areStringSetsEqual(current.selectedFolderIds, baseline.selectedFolderIds)
  );
}

interface WordFormProps {
  initialData?: WordWithState;
  folders?: Folder[];
  onSubmit: (data: any, options?: WordFormSubmitOptions) => Promise<void>;
  onCancel: () => void;
  preSelectedFolderIds?: string[];
  onDirtyChange?: (isDirty: boolean) => void;
}

export function hasOptionalWordDetails(
  word?: WordWithState,
  _preSelectedFolderIds?: string[]
): boolean {
  if (!word) return false;
  return Boolean(
    word.part_of_speech?.trim() ||
    word.example_sentence?.trim() ||
    word.example_translation?.trim() ||
    word.notes?.trim() ||
    (word.folderIds && word.folderIds.length > 0)
  );
}

export function WordForm({
  initialData,
  folders: foldersProp,
  onSubmit,
  onCancel,
  preSelectedFolderIds,
  onDirtyChange,
}: WordFormProps) {
  const modalDismiss = useModalDismiss();
  const [baseline, setBaseline] = useState<WordFormSnapshot>(() =>
    buildWordFormBaseline(initialData, preSelectedFolderIds)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMoreDetails, setShowMoreDetails] = useState(() =>
    hasOptionalWordDetails(initialData, preSelectedFolderIds)
  );

  const wordInputRef = useRef<HTMLInputElement>(null);
  const submitModeRef = useRef<'close' | 'addAnother'>('close');

  const [word, setWord] = useState(baseline.word);
  const [meaning, setMeaning] = useState(baseline.meaning);
  const [level, setLevel] = useState<CEFRLevel>(baseline.level);
  const [partOfSpeech, setPartOfSpeech] = useState(baseline.partOfSpeech);
  const [exampleSentence, setExampleSentence] = useState(baseline.exampleSentence);
  const [exampleTranslation, setExampleTranslation] = useState(baseline.exampleTranslation);
  const [notes, setNotes] = useState(baseline.notes);

  // Folder selection
  const [fetchedFolders, setFetchedFolders] = useState<Folder[]>([]);
  const folders = foldersProp ?? fetchedFolders;
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(baseline.selectedFolderIds);

  const dirty = isWordFormDirty(
    {
      word,
      meaning,
      level,
      partOfSpeech,
      exampleSentence,
      exampleTranslation,
      notes,
      selectedFolderIds,
    },
    baseline
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    wordInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (foldersProp !== undefined) return;
    getFolders()
      .then(data => setFetchedFolders(data.folders))
      .catch(console.error);
  }, [foldersProp]);

  const selectedFolderNames = selectedFolderIds
    .map((id) => folders.find((f) => f.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  const toggleFolder = (folderId: string) => {
    setSelectedFolderIds(prev =>
      prev.includes(folderId)
        ? prev.filter(id => id !== folderId)
        : [...prev, folderId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const keepOpen = !initialData && submitModeRef.current === 'addAnother';
    submitModeRef.current = 'close';
    setError(null);
    setLoading(true);

    try {
      const payload = {
        word,
        meaning,
        level,
        part_of_speech: partOfSpeech || null,
        example_sentence: exampleSentence || null,
        example_translation: exampleTranslation || null,
        notes: notes || null,
        folderIds: selectedFolderIds,
      };
      await onSubmit(payload, keepOpen ? { keepOpen: true } : undefined);
      if (keepOpen) {
        const nextBaseline: WordFormSnapshot = {
          word: '',
          meaning: '',
          level,
          partOfSpeech: '',
          exampleSentence: '',
          exampleTranslation: '',
          notes: '',
          selectedFolderIds: [...selectedFolderIds],
        };
        setBaseline(nextBaseline);
        setWord('');
        setMeaning('');
        setPartOfSpeech('');
        setExampleSentence('');
        setExampleTranslation('');
        setNotes('');
        onDirtyChange?.(false);
        setLoading(false);
        requestAnimationFrame(() => {
          wordInputRef.current?.focus();
        });
      } else {
        setBaseline({
          word,
          meaning,
          level,
          partOfSpeech,
          exampleSentence,
          exampleTranslation,
          notes,
          selectedFolderIds: [...selectedFolderIds],
        });
        onDirtyChange?.(false);
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pb-5 flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive/10 text-destructive border border-destructive/25 rounded-lg text-sm"
          >
            {error}
          </div>
        )}

        {!initialData && selectedFolderNames.length > 0 && (
          <p
            data-testid="word-form-folder-context"
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <FolderIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Adding to:</span>
            <span className="font-medium text-foreground truncate">
              {selectedFolderNames.join(', ')}
            </span>
          </p>
        )}

        <Input
          ref={wordInputRef}
          label="Word"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          required
          placeholder="e.g. reluctant"
        />

        <Input
          label="Meaning"
          value={meaning}
          onChange={(e) => setMeaning(e.target.value)}
          required
          placeholder="e.g. unwilling or hesitant to do something"
        />

        <Select
          label="CEFR Level"
          value={level}
          onChange={(e) => setLevel(e.target.value as CEFRLevel)}
          required
          options={[
            { value: 'A1', label: 'A1' },
            { value: 'A2', label: 'A2' },
            { value: 'B1', label: 'B1' },
            { value: 'B2', label: 'B2' },
            { value: 'C1', label: 'C1' },
            { value: 'C2', label: 'C2' },
          ]}
        />

        {/* Collapsible Optional Details */}
        <div className="pt-1">
          <button
            type="button"
            id="word-form-more-details-toggle"
            aria-expanded={showMoreDetails}
            aria-controls="word-form-more-details"
            onClick={() => setShowMoreDetails((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 min-h-[44px] px-3.5 py-2 rounded-xl border border-border bg-secondary/40 hover:bg-secondary/70 text-sm font-medium text-foreground transition-colors cursor-pointer touch-manipulation"
          >
            <span>More details (example, notes, folders)</span>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-150 ${
                showMoreDetails ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {showMoreDetails && (
            <div id="word-form-more-details" className="mt-4 flex flex-col gap-4">
              <Input
                label="Part of Speech"
                value={partOfSpeech}
                onChange={(e) => setPartOfSpeech(e.target.value)}
                placeholder="e.g. adjective"
              />

              <Textarea
                id="word-form-example-sentence"
                label="Example Sentence"
                value={exampleSentence}
                onChange={(e) => setExampleSentence(e.target.value)}
                rows={2}
                placeholder="She was reluctant to accept the offer."
              />

              <Textarea
                id="word-form-example-translation"
                label="Example Translation"
                value={exampleTranslation}
                onChange={(e) => setExampleTranslation(e.target.value)}
                rows={2}
                placeholder="Translation of the example sentence"
              />

              {/* Live Sentence Practice readiness cue */}
              {(() => {
                const sentenceReady = isSentencePracticeReady({
                  example_sentence: exampleSentence,
                  example_translation: exampleTranslation,
                });
                return (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="sentence-practice-cue"
                    className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs leading-relaxed transition-colors ${
                      sentenceReady
                        ? 'bg-accent/70 border-primary/25 text-accent-foreground'
                        : 'bg-secondary/40 border-border text-muted-foreground'
                    }`}
                  >
                    <MessageSquareText
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        sentenceReady ? 'text-primary' : 'text-muted-foreground'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <span className={`font-medium ${sentenceReady ? 'text-foreground' : 'text-foreground/80'}`}>
                        {sentenceReady ? 'Sentence Practice ready' : 'Sentence Practice'}
                      </span>
                      <span className="mx-1.5 text-muted-foreground" aria-hidden="true">·</span>
                      <span>
                        {sentenceReady
                          ? 'This word will be included in Sentence Practice.'
                          : 'Add both an example sentence and its translation to enable Sentence Practice.'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <Textarea
                id="word-form-notes"
                label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Usage nuances, collocations, or register notes..."
              />

              {/* Folder selection */}
              {folders.length > 0 && (
                <fieldset className="flex flex-col gap-2 border-0 p-0 m-0 min-w-0">
                  <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Folders
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {folders.map((folder) => {
                      const isSelected = selectedFolderIds.includes(folder.id);
                      return (
                        <button
                          key={folder.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => toggleFolder(folder.id)}
                          className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors cursor-pointer touch-manipulation ${
                            isSelected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-secondary/60'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: isSelected ? 'currentColor' : folder.color }}
                          />
                          {folder.name}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">Tap to toggle folder membership</p>
                </fieldset>
              )}
            </div>
          )}
        </div>
      </div>

      {!modalDismiss.isDiscardConfirmVisible && (
        <div
          data-testid="word-form-footer"
          className="shrink-0 flex flex-wrap items-center justify-end gap-2 sm:gap-3 px-5 sm:px-6 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-5 border-t border-border bg-card"
        >
          <Button
            type="button"
            variant={initialData ? 'secondary' : 'ghost'}
            onClick={() => {
              if (modalDismiss.requestDismiss) {
                modalDismiss.requestDismiss();
              } else {
                onCancel();
              }
            }}
            className="px-3 sm:px-4 text-muted-foreground hover:text-foreground"
          >
            Cancel
          </Button>
          {!initialData && (
            <Button
              type="submit"
              variant="secondary"
              disabled={loading}
              onClick={() => {
                submitModeRef.current = 'addAnother';
              }}
              className="px-3 sm:px-4"
            >
              Save &amp; Add Another
            </Button>
          )}
          <Button
            type="submit"
            disabled={loading}
            onClick={() => {
              submitModeRef.current = 'close';
            }}
            className="px-4"
          >
            {loading ? 'Saving...' : 'Save'}
          </Button>
        </div>
      )}
    </form>
  );
}
