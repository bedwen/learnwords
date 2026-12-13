import React from 'react';
import { Folder } from '../../types';
import { AllWordsCard, FolderCard, UngroupedCard, TrashCard } from './FolderCard';

interface FolderGridProps {
  folders: Folder[];
  totalWordCount: number;
  ungroupedCount: number;
  trashCount?: number;
  loading: boolean;
  onOpenFolder: (folderId: string, folderName: string) => void;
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
  onEditFolder,
  onDeleteFolder,
}: FolderGridProps) {
  if (loading && folders.length === 0) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 animate-pulse">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 bg-card rounded-xl border border-border" />
        ))}
      </div>
    );
  }

  return (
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
  );
}
