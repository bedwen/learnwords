import { useCallback, useState } from 'react';

export const STUDY_SHORTCUTS_STORAGE_KEY = 'learnwords_study_shortcuts_enabled';

export function loadStudyShortcutsEnabled(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STUDY_SHORTCUTS_STORAGE_KEY);
      if (saved === 'false') {
        return false;
      }
      if (saved === 'true') {
        return true;
      }
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
  return true;
}

export function saveStudyShortcutsEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STUDY_SHORTCUTS_STORAGE_KEY, String(enabled));
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
}

export function useStudyShortcutsPreference() {
  const [shortcutsEnabled, setShortcutsEnabledState] = useState<boolean>(() =>
    loadStudyShortcutsEnabled()
  );

  const setShortcutsEnabled = useCallback((next: boolean) => {
    setShortcutsEnabledState(next);
    saveStudyShortcutsEnabled(next);
  }, []);

  const toggleShortcuts = useCallback(() => {
    setShortcutsEnabledState((prev) => {
      const next = !prev;
      saveStudyShortcutsEnabled(next);
      return next;
    });
  }, []);

  return {
    shortcutsEnabled,
    setShortcutsEnabled,
    toggleShortcuts,
  };
}
