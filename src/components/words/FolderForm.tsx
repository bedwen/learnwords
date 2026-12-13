import React, { useEffect, useState } from 'react';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { useModalDismiss } from '../ui/Modal';
import { Folder } from '../../types';

const PRESET_COLORS = [
  '#94a3b8', // slate gray
  '#f87171', // soft red
  '#fb923c', // soft orange
  '#fbbf24', // amber
  '#a3e635', // lime
  '#34d399', // emerald
  '#22d3ee', // cyan
  '#60a5fa', // blue
  '#a78bfa', // violet
  '#f472b6', // pink
];

export interface FolderFormSnapshot {
  name: string;
  color: string;
}

export function buildFolderFormBaseline(initialData?: Folder): FolderFormSnapshot {
  return {
    name: initialData?.name || '',
    color: initialData?.color || PRESET_COLORS[0],
  };
}

export function isFolderFormDirty(
  current: FolderFormSnapshot,
  baseline: FolderFormSnapshot
): boolean {
  return (
    current.name !== baseline.name ||
    current.color.toLowerCase() !== baseline.color.toLowerCase()
  );
}

interface FolderFormProps {
  initialData?: Folder;
  onSubmit: (data: { name: string; color: string }) => Promise<void>;
  onCancel: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
}

export function FolderForm({ initialData, onSubmit, onCancel, onDirtyChange }: FolderFormProps) {
  const modalDismiss = useModalDismiss();
  const [baseline, setBaseline] = useState<FolderFormSnapshot>(() =>
    buildFolderFormBaseline(initialData)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(baseline.name);
  const [color, setColor] = useState(baseline.color);
  const [showCustom, setShowCustom] = useState(false);

  const dirty = isFolderFormDirty({ name, color }, baseline);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Folder name is required');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const trimmedName = name.trim();
      await onSubmit({ name: trimmedName, color });
      setBaseline({ name: trimmedName, color });
      onDirtyChange?.(false);
    } catch (err: any) {
      setError(err.message || 'An error occurred');
      setLoading(false);
    }
  };

  const handleCancelClick = () => {
    if (modalDismiss.requestDismiss) {
      modalDismiss.requestDismiss();
    } else {
      onCancel();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {error && (
        <div className="p-3 bg-destructive/10 text-destructive border border-destructive/25 rounded-lg text-sm">
          {error}
        </div>
      )}

      <Input
        label="Folder Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        placeholder="e.g. Business English"
      />

      <div className="flex flex-col gap-2">
        <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Color</label>
        <div className="flex flex-wrap gap-2">
          {PRESET_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => { setColor(c); setShowCustom(false); }}
              className={`w-11 h-11 md:w-9 md:h-9 rounded-lg border-2 transition-transform cursor-pointer touch-manipulation ${
                color === c && !showCustom ? 'border-foreground scale-105' : 'border-transparent'
              }`}
              style={{ backgroundColor: c }}
              title={c}
              aria-label={`Select color ${c}`}
            />
          ))}
          <button
            type="button"
            onClick={() => setShowCustom(!showCustom)}
            className="w-11 h-11 md:w-9 md:h-9 rounded-lg border-2 border-dashed border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors text-xs cursor-pointer touch-manipulation"
            title="Custom color"
          >
            +
          </button>
        </div>
        {showCustom && (
          <div className="flex items-center gap-3 mt-2">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-10 h-9 rounded border border-border cursor-pointer"
            />
            <span className="text-xs font-mono text-muted-foreground">{color}</span>
          </div>
        )}
      </div>

      {!modalDismiss.isDiscardConfirmVisible && (
        <div
          data-testid="folder-form-footer"
          className="flex justify-end gap-3 mt-2 pt-4 border-t border-border"
        >
          <Button type="button" variant="secondary" onClick={handleCancelClick}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading ? 'Saving...' : initialData ? 'Save Changes' : 'Create Folder'}
          </Button>
        </div>
      )}
    </form>
  );
}
