import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useBackButtonHandler } from '../../context/BackButtonContext';

export const MODAL_DRAG_DISMISS_THRESHOLD_PX = 96;
export const MODAL_DRAG_FLICK_MIN_OFFSET_PX = 40;
export const MODAL_DRAG_FLICK_VELOCITY_PX_PER_MS = 0.5;

const MOBILE_BREAKPOINT_PX = 640;

export type ModalDismissTrigger =
  | 'escape'
  | 'back'
  | 'backdrop'
  | 'close-button'
  | 'drag'
  | 'cancel';

export type ModalDismissOutcome = 'close' | 'show-confirm' | 'cancel-confirm';

/**
 * Pure state-transition resolver for Modal dismiss gestures.
 * - Unmodified modals always close immediately on the first gesture.
 * - Dirty modals reveal the inline discard confirmation strip instead of closing.
 * - Pressing Escape or Android hardware Back while the confirmation strip is visible
 *   cancels the discard prompt and returns to editing, never silently discarding.
 */
export function resolveModalDismissAction(
  hasUnsavedChanges: boolean,
  isConfirmVisible: boolean,
  trigger: ModalDismissTrigger
): ModalDismissOutcome {
  if (!hasUnsavedChanges) {
    return 'close';
  }
  if (isConfirmVisible) {
    if (trigger === 'escape' || trigger === 'back') {
      return 'cancel-confirm';
    }
    return 'show-confirm';
  }
  return 'show-confirm';
}

export interface ModalDismissContextValue {
  requestDismiss?: () => void;
  isDiscardConfirmVisible: boolean;
}

const ModalDismissContext = createContext<ModalDismissContextValue>({
  requestDismiss: undefined,
  isDiscardConfirmVisible: false,
});

export function useModalDismiss(): ModalDismissContextValue {
  return useContext(ModalDismissContext);
}

/**
 * Clamps vertical drag delta for bottom-sheet dismissal (downward only).
 */
export function computeModalDragOffset(deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY <= 0) return 0;
  return Math.round(deltaY);
}

/**
 * Determines whether releasing a downward sheet drag should close the modal.
 */
export function shouldDismissModalDrag(offsetPx: number, elapsedMs: number): boolean {
  if (offsetPx >= MODAL_DRAG_DISMISS_THRESHOLD_PX) return true;
  if (offsetPx >= MODAL_DRAG_FLICK_MIN_OFFSET_PX && elapsedMs > 0) {
    return offsetPx / elapsedMs >= MODAL_DRAG_FLICK_VELOCITY_PX_PER_MS;
  }
  return false;
}

export interface MobileViewportMetrics {
  maxHeightPx: number;
  keyboardInsetPx: number;
}

/**
 * Computes mobile bottom-sheet max-height and keyboard bottom inset from visualViewport metrics.
 */
export function computeMobileViewportMetrics(
  visualHeight: number,
  visualOffsetTop: number,
  innerHeight: number
): MobileViewportMetrics {
  const safeVisualHeight = Math.max(200, Math.floor(visualHeight));
  const keyboardInsetPx = Math.max(0, Math.round(innerHeight - visualHeight - visualOffsetTop));
  const isKeyboardOpen = keyboardInsetPx > 80 || (innerHeight > 0 && visualHeight < innerHeight - 80);
  const maxHeightPx = isKeyboardOpen
    ? Math.max(200, safeVisualHeight - 16)
    : Math.max(200, Math.floor(safeVisualHeight * 0.88));
  return { maxHeightPx, keyboardInsetPx };
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('button, a, input, textarea, select, [role="button"]'));
}

function isModalBodyScrolledToTop(bodyEl: HTMLElement | null): boolean {
  if (!bodyEl) return true;
  if (bodyEl.scrollTop > 0) return false;
  const nestedScrollable = bodyEl.querySelector<HTMLElement>('.overflow-y-auto, [data-modal-scroll]');
  if (nestedScrollable && nestedScrollable.scrollTop > 0) return false;
  return true;
}

export function restoreModalTriggerFocus(
  trigger: Pick<HTMLElement, 'isConnected' | 'focus'> | null | undefined
): boolean {
  if (!trigger || !trigger.isConnected || typeof trigger.focus !== 'function') {
    return false;
  }
  trigger.focus();
  return true;
}

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  scrollable?: boolean;
  hideCloseButton?: boolean;
  hasUnsavedChanges?: boolean;
  discardPromptTitle?: string;
  keepEditingLabel?: string;
  discardChangesLabel?: string;
}

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  className = '',
  scrollable = true,
  hideCloseButton = false,
  hasUnsavedChanges = false,
  discardPromptTitle = 'Discard unsaved changes?',
  keepEditingLabel = 'Keep Editing',
  discardChangesLabel = 'Discard Changes',
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keepEditingButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);
  const prevIsOpenRef = useRef(false);

  if (isOpen && !prevIsOpenRef.current && typeof document !== 'undefined') {
    const active = document.activeElement;
    triggerElementRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }
  prevIsOpenRef.current = isOpen;

  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState<MobileViewportMetrics | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const restoreEditingFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected && dialog.contains(previous)) {
        previous.focus();
        return;
      }
      const firstField = dialog.querySelector<HTMLElement>(
        'input:not([disabled]), textarea:not([disabled]), select:not([disabled])'
      );
      firstField?.focus();
    });
  }, []);

  const handleKeepEditing = useCallback(() => {
    setShowDiscardConfirm(false);
    restoreEditingFocus();
  }, [restoreEditingFocus]);

  const handleConfirmDiscard = useCallback(() => {
    setShowDiscardConfirm(false);
    onClose();
  }, [onClose]);

  const handleDismiss = useCallback(
    (trigger: ModalDismissTrigger) => {
      const outcome = resolveModalDismissAction(hasUnsavedChanges, showDiscardConfirm, trigger);
      if (outcome === 'close') {
        setShowDiscardConfirm(false);
        onClose();
        return;
      }
      if (outcome === 'cancel-confirm') {
        handleKeepEditing();
        return;
      }
      if (!showDiscardConfirm && typeof document !== 'undefined') {
        const active = document.activeElement as HTMLElement | null;
        if (active && dialogRef.current?.contains(active)) {
          previousFocusRef.current = active;
        }
      }
      setShowDiscardConfirm(true);
      requestAnimationFrame(() => {
        keepEditingButtonRef.current?.focus();
      });
    },
    [hasUnsavedChanges, showDiscardConfirm, onClose, handleKeepEditing]
  );

  const handleBackButton = useCallback(() => {
    handleDismiss('back');
    return true;
  }, [handleDismiss]);

  useBackButtonHandler(isOpen, handleBackButton);

  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) {
      setShowDiscardConfirm(false);
    }
  }, [isOpen, hasUnsavedChanges]);

  const dragStateRef = useRef<{
    source: 'pointer' | 'touch' | null;
    pointerId: number | null;
    touchId: number | null;
    startY: number;
    startTime: number;
    currentOffset: number;
  }>({
    source: null,
    pointerId: null,
    touchId: null,
    startY: 0,
    startTime: 0,
    currentOffset: 0,
  });

  const resetDrag = useCallback(() => {
    dragStateRef.current = {
      source: null,
      pointerId: null,
      touchId: null,
      startY: 0,
      startTime: 0,
      currentOffset: 0,
    };
    setIsDragging(false);
    setDragOffset(0);
  }, []);

  const scrollFocusedInputIntoView = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof document === 'undefined') return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !dialog.contains(active)) return;
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
      if (typeof active.scrollIntoView === 'function') {
        active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      resetDrag();
      setViewportMetrics(null);
      setShowDiscardConfirm(false);
      previousFocusRef.current = null;
    }
  }, [isOpen, resetDrag]);

  // Cap mobile bottom-sheet height to visualViewport when soft keyboard opens
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const updateViewport = () => {
      if (window.innerWidth >= MOBILE_BREAKPOINT_PX) {
        setViewportMetrics(null);
        return;
      }
      const vv = window.visualViewport;
      if (!vv) {
        setViewportMetrics(null);
        return;
      }
      setViewportMetrics(computeMobileViewportMetrics(vv.height, vv.offsetTop, window.innerHeight));
      requestAnimationFrame(() => {
        scrollFocusedInputIntoView();
      });
    };

    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);

    return () => {
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [isOpen, scrollFocusedInputIntoView]);

  // Keep focused form controls scrolled into view inside the modal on mobile
  const handleDialogFocus = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= MOBILE_BREAKPOINT_PX) return;
    requestAnimationFrame(() => {
      scrollFocusedInputIntoView();
    });
  }, [scrollFocusedInputIntoView]);

  const canStartMobileDrag = (target: EventTarget | null): boolean => {
    if (typeof window !== 'undefined' && window.innerWidth >= MOBILE_BREAKPOINT_PX) return false;
    if (isInteractiveTarget(target)) return false;
    if (!isModalBodyScrolledToTop(bodyRef.current)) return false;
    return true;
  };

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.source !== null) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!canStartMobileDrag(e.target)) return;

    dragStateRef.current = {
      source: 'pointer',
      pointerId: e.pointerId,
      touchId: null,
      startY: e.clientY,
      startTime: Date.now(),
      currentOffset: 0,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (state.source !== 'pointer' || state.pointerId !== e.pointerId) return;
    const offset = computeModalDragOffset(e.clientY - state.startY);
    state.currentOffset = offset;
    setDragOffset(offset);
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = dragStateRef.current;
    if (state.source !== 'pointer' || state.pointerId !== e.pointerId) return;
    const offset = state.currentOffset;
    const elapsed = Date.now() - state.startTime;
    resetDrag();
    if (!cancelled && shouldDismissModalDrag(offset, elapsed)) {
      handleDismiss('drag');
    }
  };

  const handleDragTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStateRef.current.source !== null) return;
    if (e.touches.length !== 1) return;
    if (!canStartMobileDrag(e.target)) return;

    const touch = e.touches[0];
    dragStateRef.current = {
      source: 'touch',
      pointerId: null,
      touchId: touch.identifier,
      startY: touch.clientY,
      startTime: Date.now(),
      currentOffset: 0,
    };
    setIsDragging(true);
  };

  const handleDragTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (state.source !== 'touch' || state.touchId === null) return;
    const touch = Array.from(e.touches).find((t) => t.identifier === state.touchId);
    if (!touch) return;
    const offset = computeModalDragOffset(touch.clientY - state.startY);
    state.currentOffset = offset;
    setDragOffset(offset);
  };

  const finishTouchDrag = (cancelled: boolean) => {
    const state = dragStateRef.current;
    if (state.source !== 'touch') return;
    const offset = state.currentOffset;
    const elapsed = Date.now() - state.startTime;
    resetDrag();
    if (!cancelled && shouldDismissModalDrag(offset, elapsed)) {
      handleDismiss('drag');
    }
  };

  const requestDismiss = useCallback(() => {
    handleDismiss('cancel');
  }, [handleDismiss]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        handleDismiss('backdrop');
      }
    },
    [handleDismiss]
  );

  const handleCloseAutoFocus = useCallback((event: Event) => {
    event.preventDefault();
    const trigger = triggerElementRef.current;
    triggerElementRef.current = null;
    restoreModalTriggerFocus(trigger);
  }, []);

  const containerStyle: React.CSSProperties | undefined =
    viewportMetrics && viewportMetrics.keyboardInsetPx > 0
      ? { paddingBottom: `${viewportMetrics.keyboardInsetPx}px` }
      : undefined;

  const dialogStyle: React.CSSProperties = {
    ...(viewportMetrics ? { maxHeight: `${viewportMetrics.maxHeightPx}px` } : {}),
    ...(dragOffset > 0 ? { transform: `translateY(${dragOffset}px)` } : {}),
    transition: isDragging ? 'none' : 'transform 200ms ease-out',
  };

  const hasDescription = Boolean(description);

  const overlayEl = (
    <Dialog.Overlay
      data-testid="modal-backdrop"
      className="fixed inset-0 z-50 bg-foreground/35 dark:bg-black/65 transition-opacity"
    />
  );

  const contentWrapperEl = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
      style={containerStyle}
    >
      <Dialog.Content
          ref={dialogRef}
          style={dialogStyle}
          onFocus={handleDialogFocus}
          onCloseAutoFocus={handleCloseAutoFocus}
          onEscapeKeyDown={(event) => {
            if (hasUnsavedChanges) {
              event.preventDefault();
              handleDismiss('escape');
            }
          }}
          onPointerDownOutside={(event) => {
            if (hasUnsavedChanges) {
              event.preventDefault();
              handleDismiss('backdrop');
            }
          }}
          onInteractOutside={(event) => {
            if (hasUnsavedChanges) {
              event.preventDefault();
            }
          }}
          {...(!hasDescription ? { 'aria-describedby': undefined } : {})}
          className={cn(
            'pointer-events-auto relative z-50 w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-border bg-card max-h-[88dvh] sm:max-h-[90vh] flex flex-col overflow-hidden text-card-foreground focus:outline-none',
            className
          )}
        >
          <div
            data-testid="modal-drag-header"
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={(e) => finishPointerDrag(e, false)}
            onPointerCancel={(e) => finishPointerDrag(e, true)}
            onTouchStart={handleDragTouchStart}
            onTouchMove={handleDragTouchMove}
            onTouchEnd={() => finishTouchDrag(false)}
            onTouchCancel={() => finishTouchDrag(true)}
            className="shrink-0 px-5 pt-3 sm:px-6 sm:pt-6 pb-4 touch-none sm:touch-auto select-none"
          >
            {/* Mobile bottom sheet drag handle affordance */}
            <div
              data-testid="modal-drag-handle"
              className="w-full py-2 mb-2 flex justify-center cursor-grab active:cursor-grabbing sm:hidden"
              aria-hidden="true"
            >
              <div className="w-10 h-1 bg-border rounded-full" />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <Dialog.Title className="font-serif text-xl font-medium tracking-tight text-foreground">
                  {title}
                </Dialog.Title>
                {hasDescription && (
                  <Dialog.Description className="text-sm text-muted-foreground mt-1 leading-relaxed">
                    {description}
                  </Dialog.Description>
                )}
              </div>
              {!hideCloseButton && (
                <Dialog.Close asChild>
                  <button
                    type="button"
                    onClick={(e) => {
                      if (hasUnsavedChanges) {
                        e.preventDefault();
                        handleDismiss('close-button');
                      }
                    }}
                    className="inline-flex items-center justify-center h-11 w-11 md:h-9 md:w-9 -mr-2 -mt-2 md:-mr-1.5 md:-mt-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors focus:outline-none focus:ring-2 focus:ring-ring touch-manipulation shrink-0"
                    aria-label="Close modal"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </Dialog.Close>
              )}
            </div>
          </div>
          <ModalDismissContext.Provider
            value={{
              requestDismiss,
              isDiscardConfirmVisible: showDiscardConfirm,
            }}
          >
            <div
              ref={bodyRef}
              className={
                scrollable
                  ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-6'
                  : 'flex-1 min-h-0 flex flex-col overflow-hidden'
              }
            >
              {children}
            </div>
          </ModalDismissContext.Provider>
          {showDiscardConfirm && (
            <div
              data-testid="modal-discard-confirmation"
              role="group"
              aria-label="Discard unsaved changes confirmation"
              className="shrink-0 border-t border-border bg-secondary/50 px-5 sm:px-6 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <p className="text-sm sm:text-[13.5px] font-medium text-foreground">
                {discardPromptTitle}
              </p>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="modal-discard-changes-btn"
                  onClick={handleConfirmDiscard}
                  className="inline-flex items-center justify-center whitespace-nowrap min-h-[44px] md:min-h-[38px] px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-secondary/70 active:scale-[0.99] text-sm sm:text-[13px] font-medium text-recall-again transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-card"
                >
                  {discardChangesLabel}
                </button>
                <button
                  ref={keepEditingButtonRef}
                  type="button"
                  data-testid="modal-keep-editing-btn"
                  onClick={handleKeepEditing}
                  className="inline-flex items-center justify-center whitespace-nowrap min-h-[44px] md:min-h-[38px] px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 active:scale-[0.99] text-sm sm:text-[13px] font-medium text-primary-foreground transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-card"
                >
                  {keepEditingLabel}
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
    </div>
  );

  return (
    <Dialog.Root open={isOpen} onOpenChange={handleOpenChange}>
      {typeof document === 'undefined' ? (
        isOpen ? (
          <>
            {overlayEl}
            {contentWrapperEl}
          </>
        ) : null
      ) : (
        <Dialog.Portal>
          {overlayEl}
          {contentWrapperEl}
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
