import React, { useEffect, useId, useState } from 'react';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { useModalDismiss } from '../ui/Modal';
import { Folder } from '../../types';

const PRESET_COLORS = [
  { hex: '#94a3b8', name: 'Slate gray' },
  { hex: '#f87171', name: 'Soft red' },
  { hex: '#fb923c', name: 'Soft orange' },
  { hex: '#fbbf24', name: 'Amber' },
  { hex: '#a3e635', name: 'Lime' },
  { hex: '#34d399', name: 'Emerald' },
  { hex: '#22d3ee', name: 'Cyan' },
  { hex: '#60a5fa', name: 'Blue' },
  { hex: '#a78bfa', name: 'Violet' },
  { hex: '#f472b6', name: 'Pink' },
] as const;

export interface FolderFormSnapshot {
  name: string;
  color: string;
}

export function buildFolderFormBaseline(initialData?: Folder): FolderFormSnapshot {
  return {
    name: initialData?.name || '',
    color: initialData?.color || PRESET_COLORS[0].hex,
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
  const customColorId = useId();
  const [baseline, setBaseline] = useState<FolderFormSnapshot>(() =>
    buildFolderFormBaseline(initialData)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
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
      setNameError('Folder name is required');
      return;
    }
    setNameError(null);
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
        <div
          role="alert"
          className="p-3 bg-destructive/10 text-destructive border border-destructive/25 rounded-lg text-sm"
        >
          {error}
        </div>
      )}

      <Input
        label="Folder Name"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(null);
        }}
        error={nameError ?? undefined}
        required
        placeholder="e.g. Business English"
      />

      <fieldset className="flex flex-col gap-2 border-0 p-0 m-0 min-w-0">
        <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
          Color
        </legend>
        <div className="flex flex-wrap gap-2">
          {PRESET_COLORS.map(({ hex, name: colorName }) => {
            const isSelected = color.toLowerCase() === hex.toLowerCase() && !showCustom;
            return (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  setColor(hex);
                  setShowCustom(false);
                }}
                className={`w-11 h-11 md:w-9 md:h-9 rounded-lg border-2 transition-transform cursor-pointer touch-manipulation ${
                  isSelected ? 'border-foreground scale-105' : 'border-transparent'
                }`}
                style={{ backgroundColor: hex }}
                title={colorName}
                aria-label={colorName}
                aria-pressed={isSelected}
              />
            );
          })}
          <button
            type="button"
            onClick={() => setShowCustom(!showCustom)}
            className="w-11 h-11 md:w-9 md:h-9 rounded-lg border-2 border-dashed border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors text-xs cursor-pointer touch-manipulation"
            title="Custom color"
            aria-label="Custom color"
            aria-expanded={showCustom}
          >
            <span aria-hidden="true">+</span>
          </button>
        </div>
        {showCustom && (
          <div className="flex items-center gap-3 mt-2">
            <label htmlFor={customColorId} className="sr-only">
              Custom color value
            </label>
            <input
              id={customColorId}
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-10 h-9 rounded border border-border cursor-pointer"
            />
            <span className="text-xs font-mono text-muted-foreground">{color}</span>
          </div>
        )}
      </fieldset>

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
