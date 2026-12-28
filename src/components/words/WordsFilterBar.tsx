import React, { useRef } from 'react';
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
  showFilters?: boolean;
  searchInputId?: string;
  placeholder?: string;
  onReset?: () => void;
}

export function WordsFilterBar({
  search,
  onSearchChange,
  level,
  onLevelChange,
  status,
  onStatusChange,
  hideStatusFilter = false,
  showFilters = true,
  searchInputId = 'global-word-search',
  placeholder = 'Search all words, meanings, or notes...',
  onReset,
}: WordsFilterBarProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hasActiveFilters = Boolean(search || level || (!hideStatusFilter && status));

  const handleClearSearch = () => {
    onSearchChange('');
    searchInputRef.current?.focus();
  };

  const handleClearFilters = () => {
    if (onReset) {
      onReset();
      return;
    }
    onSearchChange('');
    onLevelChange('');
    onStatusChange('');
  };

  return (
    <div role="search" className="flex flex-col sm:flex-row items-center gap-3">
      <div className="flex-1 w-full relative">
        <Input
          ref={searchInputRef}
          id={searchInputId}
          type="text"
          placeholder={placeholder}
          aria-label="Search words, meanings, or notes"
          value={search}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onSearchChange(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
          className={search ? 'h-11 md:h-10 pr-10' : 'h-11 md:h-10'}
        />
        {search && (
          <button
            type="button"
            onClick={handleClearSearch}
            aria-label="Clear search"
            className="absolute inset-y-0 right-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {showFilters && (
        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <div className={hideStatusFilter ? 'w-full sm:w-40' : 'w-1/2 sm:w-40'}>
            <Select
              aria-label="Filter by CEFR Level"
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
              className="h-11 md:h-10"
            />
          </div>

          {!hideStatusFilter && (
            <div className="w-1/2 sm:w-40">
              <Select
                aria-label="Filter by Mastery Status"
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
                className="h-11 md:h-10"
              />
            </div>
          )}

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="text-xs text-muted-foreground hover:text-foreground shrink-0 md:h-10 px-2.5"
              title="Clear all filters"
            >
              <X className="h-4 w-4 mr-1" aria-hidden="true" />
              Reset
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
