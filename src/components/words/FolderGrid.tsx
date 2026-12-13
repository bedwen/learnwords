import React, { useState } from 'react';
import { FolderPlus, Plus, Search } from 'lucide-react';
import { Folder } from '../../types';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { AllWordsCard, FolderCard, UngroupedCard, TrashCard } from './FolderCard';

interface FolderGridProps {
  folders: Folder[];
  totalWordCount: number;
  ungroupedCount: number;
  trashCount?: number;
  loading: boolean;
  onOpenFolder: (folderId: string, folderName: string) => void;
  onGlobalSearch: (query: string) => void;
  onNewFolder: () => void;
  onAddWord: () => void;
  onEditFolder: (e: React.MouseEvent, folder: Folder) => void;
  onDeleteFolder: (e: React.MouseEvent, folder: Folder) => void;
}

export function FolderGrid({
  folders,
  totalWordCount,
  ungroupedCount,
  trashCount = 0,
  loading,
  onOpenFolder,
  onGlobalSearch,
  onNewFolder,
  onAddWord,
  onEditFolder,
  onDeleteFolder,
}: FolderGridProps) {
  const [searchInput, setSearchInput] = useState('');

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchInput(value);
    if (value.trim().length > 0) {
      onGlobalSearch(value);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim().length > 0) {
      onGlobalSearch(searchInput);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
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
          <Button variant="secondary" onClick={onNewFolder} className="flex-1 sm:flex-initial min-h-[48px] md:min-h-0 gap-1.5">
            <FolderPlus className="h-4 w-4" />
            <span>New Folder</span>
          </Button>
          <Button onClick={onAddWord} className="flex-1 sm:flex-initial min-h-[48px] md:min-h-0 gap-1.5">
            <Plus className="h-4 w-4" />
            <span>Add Word</span>
          </Button>
        </div>
      </div>

      {/* Global Search Bar */}
      <form onSubmit={handleSearchSubmit} role="search">
        <Input
          id="global-word-search"
          type="search"
          value={searchInput}
          onChange={handleSearchChange}
          placeholder="Search all words, meanings, or notes..."
          aria-label="Search all words, meanings, or notes"
          leftIcon={<Search className="h-4 w-4" />}
          className="h-11 rounded-xl"
        />
      </form>

      {/* Folder Grid */}
      {loading && folders.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-card rounded-xl border border-border" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <AllWordsCard
            count={totalWordCount}
            onClick={() => onOpenFolder('all', 'All Words')}
          />

          {folders.map((folder) => (
            <FolderCard
              key={folder.id}
              folder={folder}
              onClick={() => onOpenFolder(folder.id, folder.name)}
              onEdit={(e) => onEditFolder(e, folder)}
              onDelete={(e) => onDeleteFolder(e, folder)}
            />
          ))}

          <UngroupedCard
            count={ungroupedCount}
            onClick={() => onOpenFolder('ungrouped', 'Ungrouped')}
          />

          <TrashCard
            count={trashCount}
            onClick={() => onOpenFolder('trash', 'Trash Bin')}
          />
        </div>
      )}
    </div>
  );
}
