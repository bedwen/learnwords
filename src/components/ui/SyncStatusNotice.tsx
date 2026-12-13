import { X } from 'lucide-react';
import type { AutoSyncFailureCategory } from '../../sync/autoSync';

export interface SyncStatusNoticeProps {
  category: Extract<AutoSyncFailureCategory, 'auth' | 'merge'>;
  onFix: () => void;
  onDismiss: () => void;
}

export function SyncStatusNotice({ category, onFix, onDismiss }: SyncStatusNoticeProps) {
  const heading = category === 'auth' ? 'Sync paused' : 'Sync failed';
  const detail =
    category === 'auth' ? 'Pairing code expired' : 'Review Direct Wi-Fi Sync settings';

  return (
    <aside
      role="status"
      aria-live="polite"
      data-testid="sync-status-notice"
      data-failure-category={category}
      className="fixed top-[calc(4.25rem+env(safe-area-inset-top,0px))] inset-x-4 md:left-auto md:right-6 md:max-w-md z-50 bg-card border border-border rounded-xl shadow-md overflow-hidden flex items-center justify-between pr-1.5"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span aria-hidden="true" className="w-1 self-stretch bg-recall-again shrink-0" />
        <p className="py-2.5 text-[13px] text-foreground truncate">
          <span className="font-medium">{heading}</span>
          <span className="text-muted-foreground"> · {detail}</span>
        </p>
      </div>
      <div className="flex items-center shrink-0 ml-2">
        <button
          type="button"
          data-testid="btn-sync-notice-fix"
          onClick={onFix}
          className="min-h-[44px] md:min-h-[36px] px-2.5 inline-flex items-center text-[13px] font-semibold text-recall-again hover:underline cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring rounded-lg"
        >
          Fix
        </button>
        <button
          type="button"
          data-testid="btn-sync-notice-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss sync notice"
          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
