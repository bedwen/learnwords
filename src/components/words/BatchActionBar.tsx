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
      className="fixed bottom-[calc(var(--mobile-nav-height)+0.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-1.5rem)] max-w-[366px] md:w-auto md:max-w-[calc(100vw-2rem)] bg-card border border-border rounded-2xl px-3 py-1.5 md:px-4 md:py-2.5 flex flex-col gap-1.5 md:flex-row md:items-center md:gap-2.5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 md:contents">
        <span className="text-xs font-semibold text-foreground whitespace-nowrap tabular-nums px-0.5 md:px-1">
          {selectedCount} {selectedCount === 1 ? 'word' : 'words'} selected
        </span>

        <Button
          id="batch-clear-selection"
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={disabled}
          className="text-muted-foreground hover:text-foreground min-h-[44px] min-w-[44px] -my-1.5 -mr-1.5 px-2 gap-1 text-xs md:order-last md:my-0 md:mr-0 md:h-8 md:min-h-0 md:min-w-0"
        >
          <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Clear</span>
        </Button>
      </div>

      <div className="flex items-center gap-1.5 flex-nowrap md:gap-2">
        {isTrash ? (
          <>
            <Button
              id="batch-restore"
              variant="secondary"
              size="sm"
              onClick={onRestore}
              disabled={disabled}
              className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-2.5 md:px-3 gap-1.5 bg-secondary/40 md:bg-card"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="md:hidden">Restore ({selectedCount})</span>
              <span className="hidden md:inline">Restore Selected ({selectedCount})</span>
            </Button>

            <Button
              id="batch-permanent-delete"
              variant="danger"
              size="sm"
              onClick={onPermanentDelete}
              disabled={disabled}
              className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-2.5 md:px-3 gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="md:hidden">Delete ({selectedCount})</span>
              <span className="hidden md:inline">Delete Forever ({selectedCount})</span>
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
                title="Change Level"
                className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-1.5 md:px-3 gap-1 md:gap-1.5 bg-secondary/40 md:bg-card"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground md:text-current" aria-hidden="true" />
                <span className="md:hidden text-[11.5px]">Level</span>
                <span className="hidden md:inline">Change Level</span>
              </Button>
            )}

            {onAddToFolder && (
              <Button
                id="batch-add-to-folder"
                variant="secondary"
                size="sm"
                onClick={onAddToFolder}
                disabled={disabled}
                title="Add to Folder"
                className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-1.5 md:px-3 gap-1 md:gap-1.5 bg-secondary/40 md:bg-card"
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0 text-muted-foreground md:text-current" aria-hidden="true" />
                <span className="md:hidden text-[11.5px]">Folder</span>
                <span className="hidden md:inline">Add to Folder</span>
              </Button>
            )}

            {canRemoveFromFolder && onRemoveFromFolder && (
              <Button
                id="batch-remove-from-folder"
                variant="secondary"
                size="sm"
                onClick={onRemoveFromFolder}
                disabled={disabled}
                title="Remove from Folder"
                className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-1.5 md:px-3 gap-1 md:gap-1.5 bg-secondary/40 md:bg-card"
              >
                <FolderMinus className="h-3.5 w-3.5 shrink-0 text-muted-foreground md:text-current" aria-hidden="true" />
                <span className="md:hidden text-[11.5px]">Remove</span>
                <span className="hidden md:inline">Remove from Folder</span>
              </Button>
            )}

            {onDelete && (
              <Button
                id="batch-delete"
                variant="danger"
                size="sm"
                onClick={onDelete}
                disabled={disabled}
                title="Delete"
                className="flex-1 min-w-0 md:flex-initial h-11 md:h-8 px-1.5 md:px-3 gap-1 md:gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="text-[11.5px] md:text-xs">Delete</span>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
