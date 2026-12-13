import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useBackButtonHandler } from '../../context/BackButtonContext';

export const MODAL_DRAG_DISMISS_THRESHOLD_PX = 96;
export const MODAL_DRAG_FLICK_MIN_OFFSET_PX = 40;
export const MODAL_DRAG_FLICK_VELOCITY_PX_PER_MS = 0.5;

const MOBILE_BREAKPOINT_PX = 640;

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

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  scrollable?: boolean;
  hideCloseButton?: boolean;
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
}: ModalProps) {
  useBackButtonHandler(isOpen, onClose);

  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState<MobileViewportMetrics | null>(null);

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
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEsc);
      document.body.style.overflow = 'hidden';
    } else {
      resetDrag();
      setViewportMetrics(null);
    }
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose, resetDrag]);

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

  // Keep focused form controls scrolled into view inside the modal
  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleFocusIn = () => {
      if (typeof window !== 'undefined' && window.innerWidth >= MOBILE_BREAKPOINT_PX) return;
      requestAnimationFrame(() => {
        scrollFocusedInputIntoView();
      });
    };

    dialog.addEventListener('focusin', handleFocusIn);
    return () => dialog.removeEventListener('focusin', handleFocusIn);
  }, [isOpen, scrollFocusedInputIntoView]);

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
      onClose();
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
      onClose();
    }
  };

  if (!isOpen) return null;

  const containerStyle: React.CSSProperties | undefined =
    viewportMetrics && viewportMetrics.keyboardInsetPx > 0
      ? { paddingBottom: `${viewportMetrics.keyboardInsetPx}px` }
      : undefined;

  const dialogStyle: React.CSSProperties = {
    ...(viewportMetrics ? { maxHeight: `${viewportMetrics.maxHeightPx}px` } : {}),
    ...(dragOffset > 0 ? { transform: `translateY(${dragOffset}px)` } : {}),
    transition: isDragging ? 'none' : 'transform 200ms ease-out',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={containerStyle}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-foreground/35 dark:bg-black/65 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* Dialog card */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        style={dialogStyle}
        className={cn(
          'relative z-50 w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-border bg-card max-h-[88dvh] sm:max-h-[90vh] flex flex-col overflow-hidden text-card-foreground',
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
              <h2 id="modal-title" className="font-serif text-xl font-medium tracking-tight text-foreground">
                {title}
              </h2>
              {description && (
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                  {description}
                </p>
              )}
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center h-11 w-11 md:h-9 md:w-9 -mr-2 -mt-2 md:-mr-1.5 md:-mt-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors focus:outline-none focus:ring-2 focus:ring-ring touch-manipulation shrink-0"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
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
      </div>
    </div>
  );
}
