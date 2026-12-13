import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FolderPlus, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { WordWithState, Folder, FolderListResponse, CEFRLevel } from '../types';
import {
  getWords,
  createWord,
  updateWord,
  deleteWord,
  removeWordFromFolder,
  batchUpdateCefr,
  batchDeleteWords,
  batchUpdateFolder,
  getTrashWords,
  getTrashCount,
  restoreWord,
  permanentDeleteWord,
  batchRestoreWords,
  batchPermanentDeleteWords,
  emptyTrash,
} from '../api/words';
import { getFolders, createFolder, updateFolder, deleteFolder as deleteFolderApi } from '../api/folders';
import { getCached, setCached } from '../api/cache';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { WordForm } from '../components/words/WordForm';
import { FolderForm } from '../components/words/FolderForm';
import { FolderGrid } from '../components/words/FolderGrid';
import { WordsFilterBar } from '../components/words/WordsFilterBar';
import { WordsTable } from '../components/words/WordsTable';
import { BatchActionBar } from '../components/words/BatchActionBar';
import { useToast } from '../context/ToastContext';
import { useBackButtonHandler } from '../context/BackButtonContext';

const CEFR_OPTIONS: { value: CEFRLevel; label: string }[] = [
  { value: 'A1', label: 'A1' },
  { value: 'A2', label: 'A2' },
  { value: 'B1', label: 'B1' },
  { value: 'B2', label: 'B2' },
  { value: 'C1', label: 'C1' },
  { value: 'C2', label: 'C2' },
];

function pluralizeWords(count: number): string {
  return `${count} ${count === 1 ? 'word' : 'words'}`;
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const VALID_CEFR_LEVELS = new Set<string>(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const VALID_STATUSES = new Set<string>(['New', 'Learning', 'Familiar', 'Strong', 'Mastered']);

export function parseWordsUrlFilters(params: URLSearchParams) {
  const rawLevel = params.get('level');
  const level = rawLevel && VALID_CEFR_LEVELS.has(rawLevel) ? rawLevel : '';
  const rawStatus = params.get('status');
  const status = rawStatus && VALID_STATUSES.has(rawStatus) ? rawStatus : '';
  const rawSearch = params.get('search') ?? '';
  const search = rawSearch.trim().length > 0 ? rawSearch : '';
  const hasAnyFilter = Boolean(level || status || search);
  return { level, status, search, hasAnyFilter };
}

export function Words() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const initialUrlFilters = parseWordsUrlFilters(searchParams);

  // Folder data
  const cachedFolders = getCached<FolderListResponse>('folders_list');
  const [folders, setFolders] = useState<Folder[]>(cachedFolders ? cachedFolders.folders : []);
  const [ungroupedCount, setUngroupedCount] = useState(cachedFolders ? cachedFolders.ungroupedCount : 0);
  const [totalWordCount, setTotalWordCount] = useState(cachedFolders?.totalWordCount ?? 0);
  const [trashCount, setTrashCount] = useState(0);
  const [foldersLoading, setFoldersLoading] = useState(!cachedFolders);

  // Current view: null = folder grid, 'all' = all words (e.g. from CEFR/status/search filter), string = specific folder ID, 'ungrouped' = ungrouped, 'trash' = trash bin
  const [activeFolderId, setActiveFolderId] = useState<string | null>(initialUrlFilters.hasAnyFilter ? 'all' : null);
  const [activeFolderName, setActiveFolderName] = useState(initialUrlFilters.hasAnyFilter ? 'All Words' : '');

  // Word data (Layer 2)
  const [words, setWords] = useState<WordWithState[]>([]);
  const [wordsLoading, setWordsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters (persistent across Layer 1 & Layer 2)
  const [search, setSearch] = useState(initialUrlFilters.search);
  const [debouncedSearch, setDebouncedSearch] = useState(initialUrlFilters.search);
  const [enteredViaGlobalSearch, setEnteredViaGlobalSearch] = useState(false);
  const [level, setLevel] = useState(initialUrlFilters.level);
  const [status, setStatus] = useState(initialUrlFilters.status);

  // Sync with ?level=, ?status=, and ?search= query parameters (e.g. navigating from Home or Statistics)
  useEffect(() => {
    const parsed = parseWordsUrlFilters(searchParams);
    if (parsed.hasAnyFilter) {
      setActiveFolderId('all');
      setActiveFolderName('All Words');
      setEnteredViaGlobalSearch(false);
      setLevel(parsed.level);
      setStatus(parsed.status);
      setSearch(parsed.search);
      setDebouncedSearch(parsed.search);
    }
  }, [searchParams]);

  // Debounce search input only
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Modal states
  const [isWordFormOpen, setIsWordFormOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<WordWithState | undefined>();
  const [isDeleteWordOpen, setIsDeleteWordOpen] = useState(false);
  const [deletingWord, setDeletingWord] = useState<WordWithState | undefined>();

  const [isPermanentDeleteWordOpen, setIsPermanentDeleteWordOpen] = useState(false);
  const [deletingPermanentWord, setDeletingPermanentWord] = useState<WordWithState | undefined>();
  const [isEmptyTrashOpen, setIsEmptyTrashOpen] = useState(false);

  const [isFolderFormOpen, setIsFolderFormOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | undefined>();
  const [isDeleteFolderOpen, setIsDeleteFolderOpen] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState<Folder | undefined>();

  // Batch selection (Layer 2)
  const [selectedWordIds, setSelectedWordIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [isBatchDeleteOpen, setIsBatchDeleteOpen] = useState(false);
  const [isBatchPermanentDeleteOpen, setIsBatchPermanentDeleteOpen] = useState(false);
  const [isBatchCefrOpen, setIsBatchCefrOpen] = useState(false);
  const [batchLevel, setBatchLevel] = useState<CEFRLevel>('A1');
  const [isBatchFolderOpen, setIsBatchFolderOpen] = useState(false);
  const [batchFolderId, setBatchFolderId] = useState('');

  // Fetch folders and trash count
  const fetchFolders = useCallback(async () => {
    if (!getCached('folders_list')) {
      setFoldersLoading(true);
    }
    try {
      const [foldersData, trashData] = await Promise.all([
        getFolders(),
        getTrashCount(),
      ]);
      setFolders(foldersData.folders);
      setUngroupedCount(foldersData.ungroupedCount);
      setTotalWordCount(foldersData.totalWordCount ?? 0);
      setTrashCount(trashData.count);
      setCached('folders_list', foldersData);
    } catch (err) {
      console.error('Failed to fetch folders:', err);
    } finally {
      setFoldersLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFolders();
  }, [fetchFolders]);

  // Fetch words inside active folder or trash bin
  const fetchWords = useCallback(async () => {
    if (activeFolderId === null) return;
    setWordsLoading(true);
    try {
      if (activeFolderId === 'trash') {
        const data = await getTrashWords({
          search: debouncedSearch,
          level,
        });
        setWords(data);
      } else {
        const data = await getWords({
          search: debouncedSearch,
          level,
          status,
          folderId: activeFolderId === 'all' ? undefined : activeFolderId,
        });
        setWords(data);
      }
      setError(null);
    } catch (err) {
      setError('An error occurred while loading words.');
    } finally {
      setWordsLoading(false);
    }
  }, [activeFolderId, debouncedSearch, level, status]);

  // Immediately fetch words on folder or filter dropdown changes
  useEffect(() => {
    if (activeFolderId === null) return;
    fetchWords();
  }, [fetchWords, activeFolderId]);

  // Refresh folders and active word list when background or manual sync completes
  useEffect(() => {
    const handleSynced = () => {
      fetchFolders();
      if (activeFolderId !== null) {
        fetchWords();
      }
    };
    window.addEventListener('learnwords:synced', handleSynced);
    return () => window.removeEventListener('learnwords:synced', handleSynced);
  }, [fetchFolders, fetchWords, activeFolderId]);

  // Keep selection limited to currently visible words (e.g. after filtering),
  // so batch actions never affect words the user cannot see.
  useEffect(() => {
    setSelectedWordIds((prev) => {
      if (prev.size === 0) return prev;
      const visible = new Set(words.map((w) => w.id));
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [words]);

  const clearSelection = () => setSelectedWordIds(new Set());

  const clearUrlFilterParams = () => {
    if (searchParams.has('level') || searchParams.has('status') || searchParams.has('search')) {
      setSearchParams({}, { replace: true });
    }
  };

  // Navigation handlers
  const openFolder = (folderId: string, folderName: string) => {
    clearUrlFilterParams();
    setActiveFolderId(folderId);
    setActiveFolderName(folderName);
    setSearch('');
    setDebouncedSearch('');
    setEnteredViaGlobalSearch(false);
    setLevel('');
    setStatus('');
    clearSelection();
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (activeFolderId === null && value.trim().length > 0) {
      clearUrlFilterParams();
      setEnteredViaGlobalSearch(true);
      setActiveFolderId('all');
      setActiveFolderName('All Words');
      setDebouncedSearch(value);
      setLevel('');
      setStatus('');
      clearSelection();
    } else if (enteredViaGlobalSearch && value === '' && !level && !status) {
      setEnteredViaGlobalSearch(false);
      setActiveFolderId(null);
      setActiveFolderName('');
      setDebouncedSearch('');
      setWords([]);
      clearSelection();
      fetchFolders();
    }
  };

  const handleResetFilters = () => {
    clearUrlFilterParams();
    setSearch('');
    setDebouncedSearch('');
    setLevel('');
    setStatus('');
    if (enteredViaGlobalSearch) {
      setEnteredViaGlobalSearch(false);
      setActiveFolderId(null);
      setActiveFolderName('');
      setWords([]);
      clearSelection();
      fetchFolders();
    }
  };

  const goBack = () => {
    clearUrlFilterParams();
    setActiveFolderId(null);
    setActiveFolderName('');
    setSearch('');
    setDebouncedSearch('');
    setEnteredViaGlobalSearch(false);
    setLevel('');
    setStatus('');
    setWords([]);
    clearSelection();
    fetchFolders();
  };

  // Android hardware Back LIFO handlers:
  // 1. Open folder registered first -> exits folder back to grid
  // 2. Batch selection registered second -> clears selection before exiting folder
  // (Open Modals register after these, so Modals always close first)
  useBackButtonHandler(activeFolderId !== null, goBack);
  useBackButtonHandler(selectedWordIds.size > 0, clearSelection);

  // Word CRUD handlers
  const handleAddWordClick = () => {
    setEditingWord(undefined);
    setIsWordFormOpen(true);
  };

  const handleEditWordClick = (word: WordWithState) => {
    setEditingWord(word);
    setIsWordFormOpen(true);
  };

  const handleDeleteWordClick = (word: WordWithState) => {
    setDeletingWord(word);
    setIsDeleteWordOpen(true);
  };

  const handleWordFormSubmit = async (data: any) => {
    try {
      if (editingWord) {
        await updateWord(editingWord.id, data);
        toast.success('Word updated.');
      } else {
        await createWord(data);
        toast.success('Word added.');
      }
    } catch (err) {
      toast.error(getErrorMessage(err, editingWord ? 'Failed to update word.' : 'Failed to add word.'));
      throw err;
    }
    setIsWordFormOpen(false);
    if (activeFolderId !== null) {
      fetchWords();
    }
    fetchFolders();
  };

  const confirmDeleteWord = async () => {
    if (!deletingWord) return;
    try {
      await deleteWord(deletingWord.id);
      setIsDeleteWordOpen(false);
      setDeletingWord(undefined);
      toast.success('Word deleted.');
      if (activeFolderId !== null) {
        fetchWords();
      }
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete word.'));
    }
  };

  const handleRemoveFromFolder = async (word: WordWithState) => {
    if (!activeFolderId || activeFolderId === 'ungrouped') return;
    try {
      await removeWordFromFolder(word.id, activeFolderId);
      toast.success('Word removed from folder.');
      fetchWords();
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to remove word from folder.'));
    }
  };

  // Batch selection handlers
  const handleToggleSelect = (id: string) => {
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    const allSelected = words.length > 0 && words.every((w) => selectedWordIds.has(w.id));
    setSelectedWordIds(allSelected ? new Set() : new Set(words.map((w) => w.id)));
  };

  const isRealFolder =
    activeFolderId !== null &&
    activeFolderId !== 'ungrouped' &&
    activeFolderId !== 'trash' &&
    activeFolderId !== 'all';
  const isTrash = activeFolderId === 'trash';
  const addTargetFolders = folders.filter((f) => f.id !== activeFolderId);

  const runBatchAction = async (
    action: () => Promise<string>,
    fallbackError: string,
    onSuccess?: () => void
  ) => {
    setBatchBusy(true);
    try {
      const message = await action();
      onSuccess?.();
      toast.success(message);
      clearSelection();
      fetchWords();
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, fallbackError));
    } finally {
      setBatchBusy(false);
    }
  };

  const openBatchCefr = () => {
    setBatchLevel('A1');
    setIsBatchCefrOpen(true);
  };

  const openBatchFolder = () => {
    setBatchFolderId(addTargetFolders[0]?.id ?? '');
    setIsBatchFolderOpen(true);
  };

  const confirmBatchCefr = async () => {
    const ids = [...selectedWordIds];
    await runBatchAction(async () => {
      const { count } = await batchUpdateCefr(ids, batchLevel);
      return `Level set to ${batchLevel} for ${pluralizeWords(count)}.`;
    }, 'Failed to update CEFR level.', () => setIsBatchCefrOpen(false));
  };

  const confirmBatchDelete = async () => {
    const ids = [...selectedWordIds];
    await runBatchAction(async () => {
      const { count } = await batchDeleteWords(ids);
      return `${pluralizeWords(count)} deleted.`;
    }, 'Failed to delete words.', () => setIsBatchDeleteOpen(false));
  };

  // Trash single handlers
  const handleRestoreWord = async (word: WordWithState) => {
    try {
      await restoreWord(word.id);
      toast.success('Word restored.');
      fetchWords();
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to restore word.'));
    }
  };

  const handlePermanentDeleteWordClick = (word: WordWithState) => {
    setDeletingPermanentWord(word);
    setIsPermanentDeleteWordOpen(true);
  };

  const confirmPermanentDeleteWord = async () => {
    if (!deletingPermanentWord) return;
    try {
      await permanentDeleteWord(deletingPermanentWord.id);
      setIsPermanentDeleteWordOpen(false);
      setDeletingPermanentWord(undefined);
      toast.success('Word permanently deleted.');
      fetchWords();
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete word permanently.'));
    }
  };

  // Trash batch handlers
  const handleBatchRestore = async () => {
    const ids = [...selectedWordIds];
    await runBatchAction(async () => {
      const { count } = await batchRestoreWords(ids);
      return `${pluralizeWords(count)} restored.`;
    }, 'Failed to restore words.');
  };

  const confirmBatchPermanentDelete = async () => {
    const ids = [...selectedWordIds];
    await runBatchAction(async () => {
      const { count } = await batchPermanentDeleteWords(ids);
      return `${pluralizeWords(count)} permanently deleted.`;
    }, 'Failed to permanently delete words.', () => setIsBatchPermanentDeleteOpen(false));
  };

  const confirmEmptyTrash = async () => {
    try {
      await emptyTrash();
      setIsEmptyTrashOpen(false);
      toast.success('Trash emptied.');
      clearSelection();
      fetchWords();
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to empty trash.'));
    }
  };

  const confirmBatchAddToFolder = async () => {
    if (!batchFolderId) return;
    const ids = [...selectedWordIds];
    const folderName = folders.find((f) => f.id === batchFolderId)?.name ?? 'folder';
    await runBatchAction(async () => {
      await batchUpdateFolder(ids, batchFolderId, 'add');
      return `${pluralizeWords(ids.length)} added to ${folderName}.`;
    }, 'Failed to add words to folder.', () => setIsBatchFolderOpen(false));
  };

  const handleBatchRemoveFromFolder = async () => {
    if (!isRealFolder || !activeFolderId) return;
    const ids = [...selectedWordIds];
    await runBatchAction(async () => {
      await batchUpdateFolder(ids, activeFolderId, 'remove');
      return `${pluralizeWords(ids.length)} removed from ${activeFolderName}.`;
    }, 'Failed to remove words from folder.');
  };

  // Folder CRUD handlers
  const handleCreateFolderClick = () => {
    setEditingFolder(undefined);
    setIsFolderFormOpen(true);
  };

  const handleEditFolderClick = (e: React.MouseEvent, folder: Folder) => {
    e.stopPropagation();
    setEditingFolder(folder);
    setIsFolderFormOpen(true);
  };

  const handleDeleteFolderClick = (e: React.MouseEvent, folder: Folder) => {
    e.stopPropagation();
    setDeletingFolder(folder);
    setIsDeleteFolderOpen(true);
  };

  const handleFolderFormSubmit = async (data: { name: string; color: string }) => {
    try {
      if (editingFolder) {
        await updateFolder(editingFolder.id, data);
        toast.success('Folder updated.');
      } else {
        await createFolder(data);
        toast.success('Folder created.');
      }
    } catch (err) {
      toast.error(getErrorMessage(err, editingFolder ? 'Failed to update folder.' : 'Failed to create folder.'));
      throw err;
    }
    setIsFolderFormOpen(false);
    setEditingFolder(undefined);
    fetchFolders();
  };

  const confirmDeleteFolder = async () => {
    if (!deletingFolder) return;
    try {
      await deleteFolderApi(deletingFolder.id);
      setIsDeleteFolderOpen(false);
      setDeletingFolder(undefined);
      toast.success('Folder deleted.');
      fetchFolders();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete folder.'));
    }
  };

  const getPreSelectedFolderIds = (): string[] => {
    if (
      activeFolderId &&
      activeFolderId !== 'ungrouped' &&
      activeFolderId !== 'trash' &&
      activeFolderId !== 'all'
    ) {
      return [activeFolderId];
    }
    return [];
  };

  return (
    <>
      <div className={`space-y-5 ${activeFolderId !== null && selectedWordIds.size > 0 ? 'pb-36 md:pb-24' : ''}`}>
        {/* Page Header */}
        {activeFolderId === null ? (
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
                Vocabulary
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                Collections and thematic word lists
              </p>
            </div>
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <Button variant="secondary" onClick={handleCreateFolderClick} className="flex-1 sm:flex-initial min-h-[48px] md:min-h-0 gap-1.5">
                <FolderPlus className="h-4 w-4" />
                <span>New Folder</span>
              </Button>
              <Button onClick={handleAddWordClick} className="flex-1 sm:flex-initial min-h-[48px] md:min-h-0 gap-1.5">
                <Plus className="h-4 w-4" />
                <span>Add Word</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-4 border-b border-border">
            <div className="flex items-center gap-2.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={goBack}
                className="gap-1.5 text-muted-foreground hover:text-foreground -ml-2 px-2.5"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Folders</span>
              </Button>
              <div className="h-5 w-px bg-border hidden sm:block" />
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
                  {activeFolderName}
                </h1>
                {isTrash && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Deleted words are kept here. Restore them anytime or permanently delete them.
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              {isTrash ? (
                words.length > 0 && (
                  <Button
                    id="empty-trash-btn"
                    variant="danger"
                    className="w-full sm:w-auto gap-1.5"
                    onClick={() => setIsEmptyTrashOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Empty Trash</span>
                  </Button>
                )
              ) : (
                <>
                  <Button
                    variant="secondary"
                    className="flex-1 sm:flex-initial gap-1.5"
                    onClick={() =>
                      navigate(
                        activeFolderId && activeFolderId !== 'all'
                          ? `/study?folderId=${activeFolderId}`
                          : '/study'
                      )
                    }
                  >
                    <GraduationCap className="h-4 w-4" />
                    <span>{activeFolderId === 'all' ? 'Study Words' : 'Study Folder'}</span>
                  </Button>
                  <Button onClick={handleAddWordClick} className="flex-1 sm:flex-initial gap-1.5">
                    <Plus className="h-4 w-4" />
                    <span>Add Word</span>
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Persistent Search & Filter Bar (remains mounted across Layer 1 and Layer 2) */}
        <WordsFilterBar
          searchInputId="global-word-search"
          search={search}
          onSearchChange={handleSearchChange}
          level={level}
          onLevelChange={setLevel}
          status={status}
          onStatusChange={setStatus}
          showFilters={activeFolderId !== null}
          hideStatusFilter={isTrash}
          onReset={handleResetFilters}
          placeholder={
            activeFolderId === null || activeFolderId === 'all'
              ? 'Search all words, meanings, or notes...'
              : 'Search words, meanings, or notes...'
          }
        />

        {activeFolderId === null ? (
          /* Layer 1: Folder Grid */
          <FolderGrid
            folders={folders}
            totalWordCount={totalWordCount}
            ungroupedCount={ungroupedCount}
            trashCount={trashCount}
            loading={foldersLoading}
            onOpenFolder={openFolder}
            onEditFolder={handleEditFolderClick}
            onDeleteFolder={handleDeleteFolderClick}
          />
        ) : (
          /* Layer 2: Folder / Trash Contents */
          <>
            <WordsTable
              words={words}
              folders={folders}
              loading={wordsLoading}
              error={error}
              isUngrouped={activeFolderId === 'ungrouped' || activeFolderId === 'all'}
              isTrash={isTrash}
              selectedWordIds={selectedWordIds}
              onToggleSelect={handleToggleSelect}
              onToggleSelectAll={handleToggleSelectAll}
              onEditWord={handleEditWordClick}
              onRemoveFromFolder={handleRemoveFromFolder}
              onDeleteWord={handleDeleteWordClick}
              onRestoreWord={handleRestoreWord}
              onPermanentDeleteWord={handlePermanentDeleteWordClick}
            />

            <BatchActionBar
              selectedCount={selectedWordIds.size}
              canRemoveFromFolder={isRealFolder}
              isTrash={isTrash}
              disabled={batchBusy}
              onRestore={handleBatchRestore}
              onPermanentDelete={() => setIsBatchPermanentDeleteOpen(true)}
              onChangeLevel={openBatchCefr}
              onAddToFolder={openBatchFolder}
              onRemoveFromFolder={handleBatchRemoveFromFolder}
              onDelete={() => setIsBatchDeleteOpen(true)}
              onClear={clearSelection}
            />
          </>
        )}
      </div>

      {/* Word Form Modal */}
      <Modal
        isOpen={isWordFormOpen}
        onClose={() => setIsWordFormOpen(false)}
        title={editingWord ? 'Edit Word' : 'Add Word'}
        scrollable={false}
      >
        <WordForm
          initialData={editingWord}
          onSubmit={handleWordFormSubmit}
          onCancel={() => setIsWordFormOpen(false)}
          preSelectedFolderIds={!editingWord ? getPreSelectedFolderIds() : undefined}
        />
      </Modal>

      {/* Delete Word Confirmation */}
      <Modal
        isOpen={isDeleteWordOpen}
        onClose={() => setIsDeleteWordOpen(false)}
        title="Move Word to Trash"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Move <strong className="text-foreground">{deletingWord?.word}</strong> to the Trash Bin? Its study history will be preserved and you can restore it anytime from the Trash Bin.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsDeleteWordOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDeleteWord}>
              Move to Trash
            </Button>
          </div>
        </div>
      </Modal>

      {/* Folder Form Modal */}
      <Modal
        isOpen={isFolderFormOpen}
        onClose={() => { setIsFolderFormOpen(false); setEditingFolder(undefined); }}
        title={editingFolder ? 'Edit Folder' : 'New Folder'}
      >
        <FolderForm
          initialData={editingFolder}
          onSubmit={handleFolderFormSubmit}
          onCancel={() => { setIsFolderFormOpen(false); setEditingFolder(undefined); }}
        />
      </Modal>

      {/* Delete Folder Confirmation */}
      <Modal
        isOpen={isDeleteFolderOpen}
        onClose={() => setIsDeleteFolderOpen(false)}
        title="Delete Folder"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Are you sure you want to delete <strong className="text-foreground">{deletingFolder?.name}</strong>? The words inside will not be deleted — they will become ungrouped.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsDeleteFolderOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDeleteFolder}>
              Delete
            </Button>
          </div>
        </div>
      </Modal>

      {/* Batch Delete Confirmation */}
      <Modal
        isOpen={isBatchDeleteOpen}
        onClose={() => setIsBatchDeleteOpen(false)}
        title="Move Words to Trash"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Move <strong className="text-foreground">{pluralizeWords(selectedWordIds.size)}</strong> to the Trash Bin? Their study history will be preserved and you can restore them anytime from the Trash Bin.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsBatchDeleteOpen(false)} disabled={batchBusy}>
              Cancel
            </Button>
            <Button id="batch-delete-confirm" variant="danger" onClick={confirmBatchDelete} disabled={batchBusy}>
              Move {pluralizeWords(selectedWordIds.size)} to Trash
            </Button>
          </div>
        </div>
      </Modal>

      {/* Batch CEFR Level */}
      <Modal
        isOpen={isBatchCefrOpen}
        onClose={() => setIsBatchCefrOpen(false)}
        title="Change Level"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Set the CEFR level for <strong className="text-foreground">{pluralizeWords(selectedWordIds.size)}</strong>. Learning progress is not affected.
          </p>
          <Select
            id="batch-cefr-level"
            label="CEFR Level"
            options={CEFR_OPTIONS}
            value={batchLevel}
            onChange={(e) => setBatchLevel(e.target.value as CEFRLevel)}
          />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsBatchCefrOpen(false)} disabled={batchBusy}>
              Cancel
            </Button>
            <Button id="batch-cefr-confirm" onClick={confirmBatchCefr} disabled={batchBusy}>
              Apply
            </Button>
          </div>
        </div>
      </Modal>

      {/* Batch Add to Folder */}
      <Modal
        isOpen={isBatchFolderOpen}
        onClose={() => setIsBatchFolderOpen(false)}
        title="Add to Folder"
      >
        <div className="space-y-6">
          {addTargetFolders.length === 0 ? (
            <p className="text-sm text-muted-foreground leading-relaxed">
              There are no other folders yet. Create a folder first from the folder overview.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Add <strong className="text-foreground">{pluralizeWords(selectedWordIds.size)}</strong> to a folder. Existing folder memberships are kept.
              </p>
              <Select
                id="batch-folder-select"
                label="Folder"
                options={addTargetFolders.map((f) => ({ value: f.id, label: f.name }))}
                value={batchFolderId}
                onChange={(e) => setBatchFolderId(e.target.value)}
              />
            </>
          )}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsBatchFolderOpen(false)} disabled={batchBusy}>
              Cancel
            </Button>
            <Button
              id="batch-folder-confirm"
              onClick={confirmBatchAddToFolder}
              disabled={batchBusy || !batchFolderId}
            >
              Add
            </Button>
          </div>
        </div>
      </Modal>

      {/* Permanent Delete Word Confirmation */}
      <Modal
        isOpen={isPermanentDeleteWordOpen}
        onClose={() => setIsPermanentDeleteWordOpen(false)}
        title="Permanently Delete Word"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Permanently delete <strong className="text-foreground">{deletingPermanentWord?.word}</strong>? Its study history will be permanently erased. This cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsPermanentDeleteWordOpen(false)}>
              Cancel
            </Button>
            <Button id="confirm-permanent-delete-btn" variant="danger" onClick={confirmPermanentDeleteWord}>
              Delete Forever
            </Button>
          </div>
        </div>
      </Modal>

      {/* Batch Permanent Delete Confirmation */}
      <Modal
        isOpen={isBatchPermanentDeleteOpen}
        onClose={() => setIsBatchPermanentDeleteOpen(false)}
        title="Permanently Delete Words"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Are you sure you want to permanently delete <strong className="text-foreground">{pluralizeWords(selectedWordIds.size)}</strong> and their entire study history? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsBatchPermanentDeleteOpen(false)} disabled={batchBusy}>
              Cancel
            </Button>
            <Button id="batch-permanent-delete-confirm" variant="danger" onClick={confirmBatchPermanentDelete} disabled={batchBusy}>
              Delete {pluralizeWords(selectedWordIds.size)} Forever
            </Button>
          </div>
        </div>
      </Modal>

      {/* Empty Trash Confirmation */}
      <Modal
        isOpen={isEmptyTrashOpen}
        onClose={() => setIsEmptyTrashOpen(false)}
        title="Empty Trash Bin"
      >
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground leading-relaxed">
            Are you sure you want to permanently delete all words in the trash? This cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setIsEmptyTrashOpen(false)}>
              Cancel
            </Button>
            <Button id="confirm-empty-trash-btn" variant="danger" onClick={confirmEmptyTrash}>
              Empty Trash
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
