import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useBackButtonHandler } from '../../context/BackButtonContext';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  scrollable?: boolean;
}

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  className = '',
  scrollable = true,
}: ModalProps) {
  useBackButtonHandler(isOpen, onClose);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEsc);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-foreground/35 dark:bg-black/65 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* Dialog card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          'relative z-50 w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-border bg-card max-h-[88dvh] sm:max-h-[90vh] flex flex-col overflow-hidden text-card-foreground',
          className
        )}
      >
        <div className="shrink-0 px-5 pt-5 sm:px-6 sm:pt-6 pb-4">
          {/* Mobile bottom sheet drag handle affordance */}
          <div className="w-10 h-1 bg-border rounded-full mx-auto mb-4 sm:hidden" />
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="modal-title" className="font-serif text-xl font-medium tracking-tight text-foreground">
                {title}
              </h2>
              {description && (
                <p className="text-sm text-muted-foreground mt-1">
                  {description}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              className="inline-flex items-center justify-center h-11 w-11 md:h-9 md:w-9 -mr-2 -mt-2 md:-mr-1.5 md:-mt-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors focus:outline-none focus:ring-2 focus:ring-ring touch-manipulation shrink-0"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div
          className={
            scrollable
              ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-6'
              : 'flex-1 min-h-0 flex flex-col overflow-hidden'
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}
