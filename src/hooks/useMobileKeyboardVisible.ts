import { useEffect, useState } from 'react';

export const MOBILE_NAV_BREAKPOINT_PX = 768;
export const KEYBOARD_BLUR_DEBOUNCE_MS = 120;
export const KEYBOARD_HEIGHT_THRESHOLD_PX = 100;
const ORIENTATION_WIDTH_DELTA_PX = 50;

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'image',
  'hidden',
]);

interface EditableElementLike {
  tagName?: string;
  type?: string;
  disabled?: boolean;
  readOnly?: boolean;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}

export interface VisualViewportLike {
  height: number;
  width?: number;
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface WindowLike {
  innerWidth: number;
  innerHeight: number;
  visualViewport?: VisualViewportLike | null;
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
}

export interface DocumentLike {
  activeElement: EventTarget | null;
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface MobileKeyboardControllerOptions {
  win: WindowLike;
  doc: DocumentLike;
  onChange: (visible: boolean) => void;
  breakpointPx?: number;
  blurDebounceMs?: number;
  heightThresholdPx?: number;
}

export interface MobileKeyboardController {
  getVisible: () => boolean;
  reset: () => void;
  destroy: () => void;
}

/**
 * Returns true when `target` is a text-entry control that opens a mobile soft keyboard.
 * Explicitly excludes non-text input types (checkbox, radio, button, submit, file, range, color, etc.)
 * as well as disabled or readOnly fields.
 */
export function isEditableTextElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;

  const el = target as EditableElementLike;
  const tagName = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';

  if (tagName === 'TEXTAREA') {
    return !el.disabled && !el.readOnly;
  }

  if (tagName === 'INPUT') {
    const rawType = el.getAttribute?.('type') ?? el.type ?? 'text';
    const normalizedType = rawType.toLowerCase().trim() || 'text';
    if (NON_TEXT_INPUT_TYPES.has(normalizedType)) {
      return false;
    }
    return !el.disabled && !el.readOnly;
  }

  if (el.isContentEditable === true) {
    return true;
  }

  const contentEditableAttr = el.getAttribute?.('contenteditable');
  if (contentEditableAttr !== null && contentEditableAttr !== undefined) {
    const normalized = contentEditableAttr.toLowerCase().trim();
    return normalized === '' || normalized === 'true' || normalized === 'plaintext-only';
  }

  return false;
}

/**
 * Creates a mobile soft-keyboard visibility detector combining:
 * 1. Editable-control focus tracking (`focusin` / `focusout`) with debounced blur handoff.
 * 2. Viewport height delta checks against a baseline rest height via `visualViewport` and `innerHeight`.
 * 3. Baseline resets on orientation changes and route transitions.
 */
export function createMobileKeyboardController({
  win,
  doc,
  onChange,
  breakpointPx = MOBILE_NAV_BREAKPOINT_PX,
  blurDebounceMs = KEYBOARD_BLUR_DEBOUNCE_MS,
  heightThresholdPx = KEYBOARD_HEIGHT_THRESHOLD_PX,
}: MobileKeyboardControllerOptions): MobileKeyboardController {
  const readMetrics = () => {
    const width = win.innerWidth;
    const innerHeight = win.innerHeight;
    const visualHeight = win.visualViewport?.height ?? innerHeight;
    const effectiveHeight = Math.min(innerHeight, visualHeight);
    const restHeight = Math.max(innerHeight, visualHeight);
    return { width, innerHeight, visualHeight, effectiveHeight, restHeight };
  };

  let initial = readMetrics();
  let baselineHeight = initial.restHeight;
  let lastWidth = initial.width;
  let isEditableFocused = isEditableTextElement(doc.activeElement);
  let hadViewportShrink = false;
  let dismissedByViewportRestore = false;
  let blurTimer: ReturnType<typeof setTimeout> | null = null;
  let visible = false;

  const clearBlurTimer = () => {
    if (blurTimer !== null) {
      win.clearTimeout(blurTimer);
      blurTimer = null;
    }
  };

  const emitIfChanged = (nextVisible: boolean) => {
    if (nextVisible !== visible) {
      visible = nextVisible;
      onChange(nextVisible);
    }
  };

  const evaluate = (options?: { allowViewportDismissal?: boolean }) => {
    const { width, innerHeight, visualHeight, effectiveHeight, restHeight } = readMetrics();

    if (width >= breakpointPx) {
      clearBlurTimer();
      hadViewportShrink = false;
      dismissedByViewportRestore = false;
      baselineHeight = restHeight;
      lastWidth = width;
      emitIfChanged(false);
      return;
    }

    // Treat significant width changes as an orientation/layout change and reset baseline
    if (Math.abs(width - lastWidth) > ORIENTATION_WIDTH_DELTA_PX) {
      lastWidth = width;
      baselineHeight = restHeight;
      hadViewportShrink = false;
      dismissedByViewportRestore = false;
    } else if (restHeight > baselineHeight) {
      baselineHeight = restHeight;
    }

    const heightDelta = Math.max(baselineHeight - effectiveHeight, innerHeight - visualHeight);
    const isViewportShrunk = heightDelta >= heightThresholdPx;

    if (isViewportShrunk) {
      hadViewportShrink = true;
      dismissedByViewportRestore = false;
    } else if (options?.allowViewportDismissal && hadViewportShrink) {
      hadViewportShrink = false;
      dismissedByViewportRestore = true;
    }

    const nextVisible = isViewportShrunk || (isEditableFocused && !dismissedByViewportRestore);
    emitIfChanged(nextVisible);
  };

  const handleFocusIn = (event: Event) => {
    const target = event.target ?? doc.activeElement;
    if (isEditableTextElement(target)) {
      clearBlurTimer();
      isEditableFocused = true;
      dismissedByViewportRestore = false;
      evaluate();
    }
  };

  const handleFocusOut = (event: Event) => {
    const focusEvent = event as FocusEvent;
    if (isEditableTextElement(focusEvent.relatedTarget)) {
      clearBlurTimer();
      isEditableFocused = true;
      dismissedByViewportRestore = false;
      evaluate();
      return;
    }

    clearBlurTimer();
    blurTimer = win.setTimeout(() => {
      blurTimer = null;
      const stillEditable = isEditableTextElement(doc.activeElement);
      isEditableFocused = stillEditable;
      if (!stillEditable) {
        dismissedByViewportRestore = false;
      }
      evaluate();
    }, blurDebounceMs);
  };

  const handleViewportResize = () => {
    evaluate({ allowViewportDismissal: true });
  };

  const handleOrientationChange = () => {
    const { width, restHeight } = readMetrics();
    lastWidth = width;
    baselineHeight = restHeight;
    hadViewportShrink = false;
    dismissedByViewportRestore = false;
    isEditableFocused = isEditableTextElement(doc.activeElement);
    evaluate();
  };

  const reset = () => {
    clearBlurTimer();
    const { width, restHeight } = readMetrics();
    lastWidth = width;
    baselineHeight = restHeight;
    hadViewportShrink = false;
    dismissedByViewportRestore = false;
    isEditableFocused = isEditableTextElement(doc.activeElement);
    evaluate();
  };

  doc.addEventListener('focusin', handleFocusIn);
  doc.addEventListener('focusout', handleFocusOut);
  win.addEventListener('resize', handleViewportResize);
  win.addEventListener('orientationchange', handleOrientationChange);
  win.visualViewport?.addEventListener('resize', handleViewportResize);

  // Run initial evaluation in case an editable input is already focused or viewport is already shrunk
  evaluate();

  const destroy = () => {
    clearBlurTimer();
    doc.removeEventListener('focusin', handleFocusIn);
    doc.removeEventListener('focusout', handleFocusOut);
    win.removeEventListener('resize', handleViewportResize);
    win.removeEventListener('orientationchange', handleOrientationChange);
    win.visualViewport?.removeEventListener('resize', handleViewportResize);
  };

  return {
    getVisible: () => visible,
    reset,
    destroy,
  };
}

/**
 * Tracks whether the mobile soft keyboard is currently active on viewports < 768px.
 * Pass `resetKey` (e.g. `location.pathname`) to reset baseline height on route transitions.
 */
export function useMobileKeyboardVisible(resetKey?: string): boolean {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const controller = createMobileKeyboardController({
      win: window,
      doc: document,
      onChange: setIsKeyboardVisible,
    });
    setIsKeyboardVisible(controller.getVisible());

    return () => {
      controller.destroy();
    };
  }, [resetKey]);

  return isKeyboardVisible;
}
