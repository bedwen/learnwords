import type { ToastItem, ToastType } from '../../context/ToastContext';

const indicatorClass: Record<ToastType, string> = {
  success: 'bg-recall-good',
  error: 'bg-destructive',
  info: 'bg-recall-easy',
};

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  isStudyRoute?: boolean;
}

export function ToastContainer({ toasts, onDismiss, isStudyRoute = false }: ToastContainerProps) {
  const positionClass = isStudyRoute
    ? 'top-[calc(4.75rem+env(safe-area-inset-top,0px))] bottom-auto md:top-auto md:bottom-6'
    : 'bottom-[calc(var(--mobile-nav-height)+0.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6';

  return (
    <div
      data-placement={isStudyRoute ? 'study' : 'default'}
      className={`fixed ${positionClass} left-4 right-4 md:left-auto md:right-6 z-50 flex flex-col gap-2 md:max-w-sm pointer-events-none`}
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === 'error' ? 'alert' : 'status'}
          data-toast-type={toast.type}
          className="pointer-events-auto bg-card text-card-foreground border border-border shadow-md rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3 transition-colors duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className={`h-2 w-2 shrink-0 rounded-full ${indicatorClass[toast.type]}`} aria-hidden="true" />
            <span className="break-words">{toast.message}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  onDismiss(toast.id);
                  toast.action?.onClick();
                }}
                className="inline-flex items-center justify-center min-h-[44px] md:min-h-[32px] px-3 rounded-lg text-xs font-semibold text-primary hover:bg-accent/70 active:bg-accent transition-colors touch-manipulation cursor-pointer"
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -mr-2 md:-mr-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors text-lg leading-none touch-manipulation"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
