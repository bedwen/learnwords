import React from 'react';
import { Folder as FolderIcon, Pencil, Trash2, FolderArchive, BookOpen } from 'lucide-react';
import { Folder } from '../../types';
import { Card } from '../ui/Card';

interface AllWordsCardProps {
  count: number;
  onClick: () => void;
}

export function AllWordsCard({ count, onClick }: AllWordsCardProps) {
  return (
    <Card
      onClick={onClick}
      className="group relative border-border bg-card p-5 text-left transition-colors duration-150 hover:border-primary/45 cursor-pointer overflow-hidden touch-manipulation"
    >
      {/* Botanical primary accent strip */}
      <div className="absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full bg-primary" />

      <div className="pl-2.5 flex items-center gap-3.5 min-w-0">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-border/60 bg-accent text-primary">
          <BookOpen className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <h3 className="font-serif text-base font-medium text-foreground tracking-tight">
            All Words
          </h3>
          <p className="text-xs text-muted-foreground tabular-nums">
            {count.toLocaleString()} {count === 1 ? 'word' : 'words'}
          </p>
        </div>
      </div>
    </Card>
  );
}

interface FolderCardProps {
  folder: Folder;
  onClick: () => void;
  onEdit: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}

export function FolderCard({ folder, onClick, onEdit, onDelete }: FolderCardProps) {
  return (
    <Card
      onClick={onClick}
      className="group relative border-border bg-card p-5 text-left transition-colors duration-150 hover:border-primary/45 cursor-pointer overflow-hidden touch-manipulation"
    >
      {/* Subtle vertical color marker */}
      <div
        className="absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full"
        style={{ backgroundColor: folder.color }}
      />

      {/* Edit / Delete actions (always accessible on touch devices, hover on desktop) */}
      <div className="absolute top-1/2 -translate-y-1/2 right-3 md:top-3 md:translate-y-0 flex items-center gap-1.5 md:gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 rounded-xl md:rounded-lg bg-secondary/60 md:bg-transparent hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
          title="Edit folder"
          aria-label={`Edit ${folder.name}`}
        >
          <Pencil className="h-4 w-4 md:h-3.5 md:w-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 rounded-xl md:rounded-lg bg-secondary/60 md:bg-transparent hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors cursor-pointer touch-manipulation"
          title="Delete folder"
          aria-label={`Delete ${folder.name}`}
        >
          <Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" />
        </button>
      </div>

      <div className="pl-2.5 pr-24 md:pr-12 flex items-center gap-3.5 min-w-0">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-border/60"
          style={{ backgroundColor: `${folder.color}16` }}
        >
          <FolderIcon className="h-5 w-5" style={{ color: folder.color }} />
        </div>
        <div className="min-w-0 space-y-0.5">
          <h3 className="font-serif text-base font-medium text-foreground tracking-tight line-clamp-1">
            {folder.name}
          </h3>
          <p className="text-xs text-muted-foreground tabular-nums">
            {folder.wordCount.toLocaleString()} {folder.wordCount === 1 ? 'word' : 'words'}
          </p>
        </div>
      </div>
    </Card>
  );
}

interface UngroupedCardProps {
  count: number;
  onClick: () => void;
}

export function UngroupedCard({ count, onClick }: UngroupedCardProps) {
  return (
    <Card
      onClick={onClick}
      className="group relative border-dashed border-border bg-card/60 p-5 text-left transition-colors duration-150 hover:border-primary/45 cursor-pointer overflow-hidden touch-manipulation"
    >
      <div className="absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full bg-muted-foreground/35" />

      <div className="pl-2.5 flex items-center gap-3.5 min-w-0">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-border/60 bg-secondary/70 text-muted-foreground">
          <FolderArchive className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <h3 className="font-serif text-base font-medium text-muted-foreground tracking-tight">
            Ungrouped
          </h3>
          <p className="text-xs text-muted-foreground tabular-nums">
            {count.toLocaleString()} {count === 1 ? 'word' : 'words'}
          </p>
        </div>
      </div>
    </Card>
  );
}

interface TrashCardProps {
  count: number;
  onClick: () => void;
}

export function TrashCard({ count, onClick }: TrashCardProps) {
  return (
    <Card
      onClick={onClick}
      className="group relative border-dashed border-border bg-card/60 p-5 text-left transition-colors duration-150 hover:border-destructive/45 cursor-pointer overflow-hidden touch-manipulation"
    >
      <div
        className={`absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full transition-colors ${
          count > 0 ? 'bg-destructive/60' : 'bg-muted-foreground/30'
        }`}
      />

      <div className="pl-2.5 flex items-center gap-3.5 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-border/60 transition-colors ${
            count > 0 ? 'bg-destructive/10 text-destructive' : 'bg-secondary/70 text-muted-foreground'
          }`}
        >
          <Trash2 className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <h3 className="font-serif text-base font-medium text-foreground tracking-tight">
            Trash Bin
          </h3>
          <p className={`text-xs tabular-nums ${count > 0 ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
            {count.toLocaleString()} deleted {count === 1 ? 'word' : 'words'}
          </p>
        </div>
      </div>
    </Card>
  );
}
