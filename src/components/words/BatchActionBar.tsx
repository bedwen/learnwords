import { Layers, FolderPlus, FolderMinus, Trash2, X, RotateCcw } from 'lucide-react';
import { Button } from '../ui/Button';

interface BatchActionBarProps {
  selectedCount: number;
  canRemoveFromFolder?: boolean;
  disabled?: boolean;
  isTrash?: boolean;
  onRestore?: () => void;
  onPermanentDelete?: () => void;
  onChangeLevel?: () => void;
  onAddToFolder?: () => void;
  onRemoveFromFolder?: () => void;
  onDelete?: () => void;
  onClear: () => void;
}

export function BatchActionBar({
  selectedCount,
  canRemoveFromFolder = false,
  disabled = false,
  isTrash = false,
  onRestore,
  onPermanentDelete,
  onChangeLevel,
  onAddToFolder,
  onRemoveFromFolder,
  onDelete,
  onClear,
}: BatchActionBarProps) {
  if (selectedCount === 0) return null;

  return (
    <div
      id="batch-action-bar"
      role="toolbar"
      aria-label="Batch word actions"
      className="fixed bottom-[calc(var(--mobile-nav-height)+0.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-2rem)] sm:w-auto max-w-[calc(100vw-2rem)] bg-card border border-border rounded-2xl px-4 py-3 flex flex-wrap items-center gap-2.5 shadow-sm"
    >
      <span className="text-xs font-semibold text-foreground whitespace-nowrap tabular-nums px-1">
        {selectedCount} {selectedCount === 1 ? 'word' : 'words'} selected
      </span>

      <div className="flex flex-wrap items-center gap-2">
        {isTrash ? (
          <>
            <Button
              id="batch-restore"
              variant="secondary"
              size="sm"
              onClick={onRestore}
              disabled={disabled}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restore Selected ({selectedCount})</span>
            </Button>

            <Button
              id="batch-permanent-delete"
              variant="danger"
              size="sm"
              onClick={onPermanentDelete}
              disabled={disabled}
              className="gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Forever ({selectedCount})</span>
            </Button>
          </>
        ) : (
          <>
            {onChangeLevel && (
              <Button
                id="batch-change-level"
                variant="secondary"
                size="sm"
                onClick={onChangeLevel}
                disabled={disabled}
                className="gap-1.5"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Change Level</span>
              </Button>
            )}

            {onAddToFolder && (
              <Button
                id="batch-add-to-folder"
                variant="secondary"
                size="sm"
                onClick={onAddToFolder}
                disabled={disabled}
                className="gap-1.5"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add to Folder</span>
              </Button>
            )}

            {canRemoveFromFolder && onRemoveFromFolder && (
              <Button
                id="batch-remove-from-folder"
                variant="secondary"
                size="sm"
                onClick={onRemoveFromFolder}
                disabled={disabled}
                className="gap-1.5"
              >
                <FolderMinus className="h-3.5 w-3.5" />
                <span>Remove from Folder</span>
              </Button>
            )}

            {onDelete && (
              <Button
                id="batch-delete"
                variant="danger"
                size="sm"
                onClick={onDelete}
                disabled={disabled}
                className="gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            )}
          </>
        )}

        <Button
          id="batch-clear-selection"
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={disabled}
          className="text-muted-foreground hover:text-foreground md:h-8 px-2 gap-1 text-xs"
        >
          <X className="h-3.5 w-3.5" />
          <span>Clear</span>
        </Button>
      </div>
    </div>
  );
}
