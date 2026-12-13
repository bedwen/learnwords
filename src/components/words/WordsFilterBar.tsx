import React, { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';

interface WordsFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  level: string;
  onLevelChange: (value: string) => void;
  status: string;
  onStatusChange: (value: string) => void;
  hideStatusFilter?: boolean;
  autoFocusSearch?: boolean;
  onSearchFocused?: () => void;
}

export function WordsFilterBar({
  search,
  onSearchChange,
  level,
  onLevelChange,
  status,
  onStatusChange,
  hideStatusFilter = false,
  autoFocusSearch = false,
  onSearchFocused,
}: WordsFilterBarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hasActiveFilters = Boolean(search || level || (!hideStatusFilter && status));

  useEffect(() => {
    if (autoFocusSearch && searchInputRef.current) {
      const el = searchInputRef.current;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // Ignore selection errors on unsupported input types
      }
      onSearchFocused?.();
    }
  }, [autoFocusSearch, onSearchFocused]);

  const handleClearFilters = () => {
    onSearchChange('');
    onLevelChange('');
    onStatusChange('');
  };

  return (
    <div className="bg-card p-3 sm:p-4 rounded-xl border border-border">
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="flex-1 w-full relative">
          <Input
            ref={searchInputRef}
            placeholder="Search words, meanings, or notes..."
            value={search}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onSearchChange(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className={hideStatusFilter ? 'w-full sm:w-40' : 'w-1/2 sm:w-40'}>
            <Select
              options={[
                { value: '', label: 'All Levels' },
                { value: 'A1', label: 'Level A1' },
                { value: 'A2', label: 'Level A2' },
                { value: 'B1', label: 'Level B1' },
                { value: 'B2', label: 'Level B2' },
                { value: 'C1', label: 'Level C1' },
                { value: 'C2', label: 'Level C2' },
              ]}
              value={level}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onLevelChange(e.target.value)}
            />
          </div>

          {!hideStatusFilter && (
            <div className="w-1/2 sm:w-40">
              <Select
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'New', label: 'New' },
                  { value: 'Learning', label: 'Learning' },
                  { value: 'Familiar', label: 'Familiar' },
                  { value: 'Strong', label: 'Strong' },
                  { value: 'Mastered', label: 'Mastered' },
                ]}
                value={status}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onStatusChange(e.target.value)}
              />
            </div>
          )}

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="text-xs text-muted-foreground hover:text-foreground shrink-0 md:h-9 px-2.5"
              title="Clear all filters"
            >
              <X className="h-4 w-4 mr-1" />
              Reset
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
