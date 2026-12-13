import React, { useEffect, useRef, useState } from 'react';
import {
  Pencil,
  FolderMinus,
  Trash2,
  BookOpen,
  RotateCcw,
  MessageSquareText,
  ChevronDown,
  Folder as FolderIcon,
} from 'lucide-react';
import { Folder, WordWithState } from '../../types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../ui/Table';

interface WordsTableProps {
  words: WordWithState[];
  folders?: Folder[];
  loading: boolean;
  error: string | null;
  isUngrouped: boolean;
  isTrash?: boolean;
  selectedWordIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onEditWord?: (word: WordWithState) => void;
  onRemoveFromFolder?: (word: WordWithState) => void;
  onDeleteWord?: (word: WordWithState) => void;
  onRestoreWord?: (word: WordWithState) => void;
  onPermanentDeleteWord?: (word: WordWithState) => void;
  initialExpandedWordIds?: Iterable<string>;
}

const checkboxClass =
  'h-4 w-4 rounded border-input bg-card text-primary focus:ring-ring focus:ring-2 cursor-pointer align-middle transition-colors';

export function isSentencePracticeReady(
  word: Pick<WordWithState, 'example_sentence' | 'example_translation'>
): boolean {
  return Boolean(word.example_sentence?.trim() && word.example_translation?.trim());
}

export function WordsTable({
  words,
  folders = [],
  loading,
  error,
  isUngrouped,
  isTrash = false,
  selectedWordIds,
  onToggleSelect,
  onToggleSelectAll,
  onEditWord,
  onRemoveFromFolder,
  onDeleteWord,
  onRestoreWord,
  onPermanentDeleteWord,
  initialExpandedWordIds,
}: WordsTableProps) {
  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  const [expandedWordIds, setExpandedWordIds] = useState<Set<string>>(
    () => new Set(initialExpandedWordIds)
  );
  const allSelected = words.length > 0 && words.every((w) => selectedWordIds.has(w.id));
  const someSelected = words.some((w) => selectedWordIds.has(w.id));
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));

  const toggleExpand = (id: string) => {
    setExpandedWordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  const getStatusLabel = (mastery: number) => {
    const statuses = ['New', 'Learning', 'Familiar', 'Strong', 'Mastered'];
    return statuses[mastery] || 'New';
  };

  return (
    <div className="bg-card rounded-2xl border border-border overflow-hidden">
      {error ? (
        <div className="p-8 text-center text-destructive font-medium">{error}</div>
      ) : loading && words.length === 0 ? (
        <div className="p-12 text-center text-muted-foreground animate-pulse">
          Loading vocabulary...
        </div>
      ) : words.length === 0 ? (
        <div className="p-16 text-center space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-secondary flex items-center justify-center text-muted-foreground">
            {isTrash ? <Trash2 className="h-5 w-5" /> : <BookOpen className="h-5 w-5" />}
          </div>
          <h3 className="font-serif text-lg font-medium text-foreground">
            {isTrash ? 'Trash bin is empty' : 'No words found'}
          </h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto">
            {isTrash
              ? 'Words you delete will appear here.'
              : 'Try adjusting your search criteria or add new words to start learning.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Dictionary Table View (md: and above) */}
          <div className="hidden md:block">
            <Table className="hidden md:table">
              <TableHeader className="bg-secondary/35">
                <TableRow>
                  <TableHead className="pl-5 pr-2 py-3 w-10">
                    <input
                      id="words-select-all"
                      ref={headerCheckboxRef}
                      type="checkbox"
                      className={checkboxClass}
                      checked={allSelected}
                      onChange={onToggleSelectAll}
                      aria-label="Select all words"
                    />
                  </TableHead>
                  <TableHead className="px-5 py-3 text-xs uppercase tracking-wider font-medium text-muted-foreground">Word</TableHead>
                  <TableHead className="px-4 py-3 text-xs uppercase tracking-wider font-medium text-muted-foreground">Level</TableHead>
                  <TableHead className="px-5 py-3 text-xs uppercase tracking-wider font-medium text-muted-foreground">Meaning</TableHead>
                  <TableHead className="px-4 py-3 text-xs uppercase tracking-wider font-medium text-muted-foreground">
                    {isTrash ? 'Deleted' : 'Status'}
                  </TableHead>
                  <TableHead className="px-5 py-3 text-xs uppercase tracking-wider font-medium text-muted-foreground text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {words.map((word) => {
                  const isSelected = selectedWordIds.has(word.id);
                  const isExpanded = expandedWordIds.has(word.id);
                  const statusLabel = getStatusLabel(word.learning_state.mastery);
                  const sentenceReady = isSentencePracticeReady(word);
                  const wordFolders = (word.folderIds ?? [])
                    .map((id) => folderById.get(id))
                    .filter((folder): folder is Folder => Boolean(folder));
                  const hasOptionalDetail = Boolean(
                    word.example_sentence?.trim() ||
                    word.example_translation?.trim() ||
                    word.notes?.trim()
                  );

                  return (
                    <React.Fragment key={word.id}>
                      <TableRow
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-secondary/60'
                            : isExpanded
                              ? 'bg-accent/35 hover:bg-accent/50'
                              : 'hover:bg-secondary/30'
                        }`}
                      >
                        <TableCell className="pl-5 pr-2 py-4 w-10 align-top">
                          <input
                            id={`word-select-${word.id}`}
                            type="checkbox"
                            className={`${checkboxClass} mt-0.5`}
                            checked={isSelected}
                            onChange={() => onToggleSelect(word.id)}
                            aria-label={`Select ${word.word}`}
                          />
                        </TableCell>
                        <TableCell className="px-5 py-4 align-top">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-baseline gap-2">
                              <span className="font-serif text-base font-medium text-foreground select-text">{word.word}</span>
                              {word.part_of_speech && (
                                <span className="font-serif text-xs text-muted-foreground italic">
                                  {word.part_of_speech}
                                </span>
                              )}
                            </div>
                            {sentenceReady && (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] text-primary/80 dark:text-primary/85 font-normal"
                                title="Ready for Sentence Practice"
                              >
                                <MessageSquareText className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Sentence ready</span>
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-4 align-top">
                          <Badge variant={word.level} className="font-semibold text-[11px] px-2 py-0">
                            {word.level}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-5 py-4 align-top text-sm text-foreground/85 max-w-md">
                          <p
                            className="line-clamp-2 break-words leading-relaxed select-text"
                            title={word.meaning}
                          >
                            {word.meaning}
                          </p>
                        </TableCell>
                        {isTrash ? (
                          <TableCell className="px-4 py-4 align-top text-muted-foreground text-xs tabular-nums">
                            {word.deleted_at ? new Date(word.deleted_at).toLocaleDateString() : '—'}
                          </TableCell>
                        ) : (
                          <TableCell className="px-4 py-4 align-top">
                            <Badge variant={statusLabel as any} className="text-[11px] px-2 py-0">
                              {statusLabel}
                            </Badge>
                          </TableCell>
                        )}
                        <TableCell className="px-5 py-4 align-top text-right">
                          <div className="flex items-center justify-end gap-1">
                            {isTrash && (
                              <>
                                <Button
                                  id={`restore-word-${word.id}`}
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => onRestoreWord?.(word)}
                                  className="h-8 px-2 text-muted-foreground hover:text-primary"
                                  title="Restore word"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span className="ml-1 text-xs">Restore</span>
                                </Button>
                                <Button
                                  id={`permanent-delete-word-${word.id}`}
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => onPermanentDeleteWord?.(word)}
                                  className="h-8 px-2 text-muted-foreground hover:text-destructive"
                                  title="Delete forever"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span className="ml-1 text-xs">Delete Forever</span>
                                </Button>
                              </>
                            )}
                            <button
                              type="button"
                              id={`word-details-toggle-${word.id}`}
                              aria-expanded={isExpanded}
                              aria-controls={`word-details-${word.id}`}
                              onClick={() => toggleExpand(word.id)}
                              className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                                isExpanded
                                  ? 'bg-accent text-accent-foreground'
                                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                              }`}
                            >
                              <span>Details</span>
                              <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>

                      {isExpanded && (
                        <TableRow
                          id={`word-details-${word.id}`}
                          className="bg-secondary/35 hover:bg-secondary/35"
                        >
                          <TableCell colSpan={6} className="px-5 py-4">
                            <div className="pl-8 pr-1 flex flex-col gap-4">
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                {/* Left: Full Definition & Notes */}
                                <div className="space-y-3">
                                  <div>
                                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                                      Full Definition
                                    </span>
                                    <p className="text-sm text-foreground leading-relaxed break-words select-text">
                                      {word.meaning}
                                    </p>
                                  </div>
                                  {word.notes?.trim() && (
                                    <div>
                                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                                        Notes
                                      </span>
                                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                                        {word.notes}
                                      </p>
                                    </div>
                                  )}
                                </div>

                                {/* Right: Example Sentence & Translation */}
                                <div className="space-y-3">
                                  {word.example_sentence?.trim() && (
                                    <div>
                                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                                        Example Sentence
                                      </span>
                                      <p className="font-serif italic text-sm text-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                                        “{word.example_sentence}”
                                      </p>
                                    </div>
                                  )}
                                  {word.example_translation?.trim() && (
                                    <div>
                                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                                        Example Translation
                                      </span>
                                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                                        {word.example_translation}
                                      </p>
                                    </div>
                                  )}
                                  {!hasOptionalDetail && (
                                    <p className="text-xs text-muted-foreground italic">
                                      No example sentence or notes added yet.
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Bottom Bar: Folders & Row Actions */}
                              <div className="pt-3 border-t border-border/80 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  {wordFolders.length > 0 && (
                                    <>
                                      <span className="text-xs font-medium text-muted-foreground">Folders:</span>
                                      {wordFolders.map((folder) => (
                                        <span
                                          key={folder.id}
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-card border border-border text-xs font-medium text-foreground"
                                        >
                                          <FolderIcon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                          {folder.name}
                                        </span>
                                      ))}
                                    </>
                                  )}
                                </div>

                                {!isTrash && (
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => onEditWord?.(word)}
                                      className="h-8 px-3 text-xs gap-1.5"
                                    >
                                      <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                                      <span>Edit</span>
                                    </Button>
                                    {!isUngrouped && (
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => onRemoveFromFolder?.(word)}
                                        className="h-8 px-3 text-xs gap-1.5 text-muted-foreground hover:text-recall-hard"
                                      >
                                        <FolderMinus className="h-3.5 w-3.5" />
                                        <span>Remove</span>
                                      </Button>
                                    )}
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => onDeleteWord?.(word)}
                                      className="h-8 px-3 text-xs gap-1.5 text-destructive hover:bg-destructive/10 hover:border-destructive/30"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span>Delete</span>
                                    </Button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Dictionary Entry List (<md:) */}
          <div className="md:hidden divide-y divide-border">
            <div className="px-1 py-1 bg-secondary/35 flex items-center justify-between text-xs text-muted-foreground">
              <label
                htmlFor="mobile-words-select-all"
                className="inline-flex items-center min-h-[44px] min-w-[44px] pr-2 cursor-pointer font-medium text-foreground touch-manipulation"
              >
                <span className="inline-flex items-center justify-center w-11 h-11 shrink-0">
                  <input
                    id="mobile-words-select-all"
                    type="checkbox"
                    className={checkboxClass}
                    checked={allSelected}
                    onChange={onToggleSelectAll}
                    aria-label="Select all words"
                  />
                </span>
                <span className="tabular-nums">Select All ({words.length})</span>
              </label>
              {selectedWordIds.size > 0 && (
                <span className="pr-2 font-semibold text-primary tabular-nums">
                  {selectedWordIds.size} selected
                </span>
              )}
            </div>
            {words.map((word) => {
              const isSelected = selectedWordIds.has(word.id);
              const isExpanded = expandedWordIds.has(word.id);
              const statusLabel = getStatusLabel(word.learning_state.mastery);
              const sentenceReady = isSentencePracticeReady(word);
              const wordFolders = (word.folderIds ?? [])
                .map((id) => folderById.get(id))
                .filter((folder): folder is Folder => Boolean(folder));
              const hasOptionalDetail = Boolean(
                word.example_sentence?.trim() ||
                word.example_translation?.trim() ||
                word.notes?.trim()
              );

              return (
                <div
                  key={word.id}
                  className={`transition-colors ${
                    isSelected ? 'bg-secondary/60' : ''
                  }`}
                >
                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-1 min-w-0">
                        <label
                          htmlFor={`mobile-word-select-${word.id}`}
                          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-3 -mt-2 shrink-0 cursor-pointer touch-manipulation"
                        >
                          <input
                            id={`mobile-word-select-${word.id}`}
                            type="checkbox"
                            className={checkboxClass}
                            checked={isSelected}
                            onChange={() => onToggleSelect(word.id)}
                            aria-label={`Select ${word.word}`}
                          />
                        </label>
                        <div className="flex items-baseline gap-1.5 flex-wrap min-w-0 pt-0.5">
                          <span className="font-serif font-medium text-lg text-foreground break-words leading-snug select-text">
                            {word.word}
                          </span>
                          {word.part_of_speech && (
                            <span className="font-serif text-xs text-muted-foreground italic">
                              {word.part_of_speech}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 pt-1">
                        <Badge variant={word.level} className="font-semibold text-[11px] px-2 py-0">
                          {word.level}
                        </Badge>
                        {isTrash ? (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {word.deleted_at ? new Date(word.deleted_at).toLocaleDateString() : 'Deleted'}
                          </span>
                        ) : (
                          <Badge variant={statusLabel as any} className="text-[11px] px-2 py-0">
                            {statusLabel}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <p
                      className="text-sm text-foreground/85 leading-relaxed pl-9 line-clamp-2 break-words select-text"
                      title={word.meaning}
                    >
                      {word.meaning}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pl-9 pt-0.5">
                      {sentenceReady ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] text-primary/80 dark:text-primary/85"
                          title="Ready for Sentence Practice"
                        >
                          <MessageSquareText className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Sentence ready</span>
                        </span>
                      ) : (
                        <span aria-hidden="true" />
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-1 ml-auto">
                        {isTrash && (
                          <>
                            <Button
                              id={`mobile-restore-word-${word.id}`}
                              variant="ghost"
                              size="sm"
                              onClick={() => onRestoreWord?.(word)}
                              className="min-h-[44px] px-2.5 text-muted-foreground hover:text-primary touch-manipulation"
                              title="Restore word"
                            >
                              <RotateCcw className="h-4 w-4" />
                              <span className="ml-1.5 text-xs font-medium">Restore</span>
                            </Button>
                            <Button
                              id={`mobile-permanent-delete-word-${word.id}`}
                              variant="ghost"
                              size="sm"
                              onClick={() => onPermanentDeleteWord?.(word)}
                              className="min-h-[44px] px-2.5 text-muted-foreground hover:text-destructive touch-manipulation"
                              title="Delete forever"
                            >
                              <Trash2 className="h-4 w-4" />
                              <span className="ml-1.5 text-xs font-medium">Delete Forever</span>
                            </Button>
                          </>
                        )}
                        <button
                          type="button"
                          id={`mobile-word-details-toggle-${word.id}`}
                          aria-expanded={isExpanded}
                          aria-controls={`mobile-word-details-${word.id}`}
                          onClick={() => toggleExpand(word.id)}
                          className={`inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer touch-manipulation ${
                            isExpanded
                              ? 'bg-accent text-accent-foreground'
                              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                          }`}
                        >
                          <span>Details</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div
                      id={`mobile-word-details-${word.id}`}
                      className="bg-secondary/35 border-t border-border/80 px-4 py-3.5 space-y-3"
                    >
                      <div>
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                          Full Definition
                        </span>
                        <p className="text-sm text-foreground leading-relaxed break-words select-text">
                          {word.meaning}
                        </p>
                      </div>

                      {word.example_sentence?.trim() && (
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            Example Sentence
                          </span>
                          <p className="font-serif italic text-sm text-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                            “{word.example_sentence}”
                          </p>
                        </div>
                      )}

                      {word.example_translation?.trim() && (
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            Example Translation
                          </span>
                          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                            {word.example_translation}
                          </p>
                        </div>
                      )}

                      {word.notes?.trim() && (
                        <div>
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                            Notes
                          </span>
                          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words select-text">
                            {word.notes}
                          </p>
                        </div>
                      )}

                      {!hasOptionalDetail && (
                        <p className="text-xs text-muted-foreground italic">
                          No example sentence or notes added yet.
                        </p>
                      )}

                      {(wordFolders.length > 0 || !isTrash) && (
                        <div className="pt-3 border-t border-border/80 flex flex-wrap items-center justify-between gap-2.5">
                          {wordFolders.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5" aria-label="Folders">
                              {wordFolders.map((folder) => (
                                <span
                                  key={folder.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-card border border-border text-xs font-medium text-foreground"
                                >
                                  <FolderIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                                  <span>{folder.name}</span>
                                </span>
                              ))}
                            </div>
                          )}

                          {!isTrash && (
                            <div className="flex flex-wrap items-center gap-2 ml-auto">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => onEditWord?.(word)}
                                className="min-h-[44px] px-3 text-xs gap-1.5 touch-manipulation"
                                title="Edit word"
                              >
                                <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                                <span>Edit</span>
                              </Button>
                              {!isUngrouped && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => onRemoveFromFolder?.(word)}
                                  className="min-h-[44px] px-3 text-xs gap-1.5 text-muted-foreground hover:text-recall-hard touch-manipulation"
                                  title="Remove from folder"
                                >
                                  <FolderMinus className="h-3.5 w-3.5" />
                                  <span>Remove</span>
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => onDeleteWord?.(word)}
                                className="min-h-[44px] px-3 text-xs gap-1.5 text-destructive hover:bg-destructive/10 hover:border-destructive/30 touch-manipulation"
                                title="Delete word"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
