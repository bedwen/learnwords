import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createMobileKeyboardController,
  isEditableTextElement,
  KEYBOARD_BLUR_DEBOUNCE_MS,
  type DocumentLike,
  type VisualViewportLike,
  type WindowLike,
} from '../src/hooks/useMobileKeyboardVisible';

interface MockElement {
  tagName: string;
  type?: string;
  disabled?: boolean;
  readOnly?: boolean;
  isContentEditable?: boolean;
  attributes: Record<string, string>;
  getAttribute: (name: string) => string | null;
}

function makeElement(
  tagName: string,
  opts: {
    type?: string;
    disabled?: boolean;
    readOnly?: boolean;
    isContentEditable?: boolean;
    attributes?: Record<string, string>;
  } = {}
): MockElement & EventTarget {
  const attrs: Record<string, string> = { ...(opts.attributes ?? {}) };
  if (opts.type !== undefined) {
    attrs.type = opts.type;
  }
  return {
    tagName,
    type: opts.type,
    disabled: opts.disabled ?? false,
    readOnly: opts.readOnly ?? false,
    isContentEditable: opts.isContentEditable ?? false,
    attributes: attrs,
    getAttribute: (name: string) => (name in attrs ? attrs[name] : null),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
}

function createMockEnvironment(initial: { width: number; height: number; visualHeight?: number }) {
  const winListeners = new Map<string, Set<(ev: Event) => void>>();
  const vvListeners = new Map<string, Set<(ev: Event) => void>>();
  const docListeners = new Map<string, Set<(ev: Event) => void>>();

  const add = (map: Map<string, Set<(ev: Event) => void>>, type: string, listener: EventListenerOrEventListenerObject) => {
    const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
    if (!map.has(type)) map.set(type, new Set());
    map.get(type)!.add(fn);
  };

  const remove = (map: Map<string, Set<(ev: Event) => void>>, type: string, listener: EventListenerOrEventListenerObject) => {
    const fn = typeof listener === 'function' ? listener : listener.handleEvent.bind(listener);
    map.get(type)?.delete(fn);
  };

  const dispatch = (map: Map<string, Set<(ev: Event) => void>>, type: string, ev: Partial<FocusEvent> = {}) => {
    for (const fn of map.get(type) ?? []) {
      fn(ev as Event);
    }
  };

  const visualViewport: VisualViewportLike = {
    height: initial.visualHeight ?? initial.height,
    width: initial.width,
    addEventListener: (type, listener) => add(vvListeners, type, listener),
    removeEventListener: (type, listener) => remove(vvListeners, type, listener),
  };

  const win: WindowLike = {
    innerWidth: initial.width,
    innerHeight: initial.height,
    visualViewport,
    addEventListener: (type, listener) => add(winListeners, type, listener),
    removeEventListener: (type, listener) => remove(winListeners, type, listener),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };

  const doc: DocumentLike = {
    activeElement: null,
    addEventListener: (type, listener) => add(docListeners, type, listener),
    removeEventListener: (type, listener) => remove(docListeners, type, listener),
  };

  return {
    win,
    doc,
    visualViewport,
    focus(el: EventTarget) {
      const prev = doc.activeElement;
      if (prev && prev !== el) {
        dispatch(docListeners, 'focusout', { target: prev, relatedTarget: el });
      }
      doc.activeElement = el;
      dispatch(docListeners, 'focusin', { target: el });
    },
    blur(relatedTarget: EventTarget | null = null) {
      const prev = doc.activeElement;
      doc.activeElement = relatedTarget;
      dispatch(docListeners, 'focusout', { target: prev, relatedTarget });
    },
    resizeViewport(next: { width?: number; innerHeight?: number; visualHeight?: number }) {
      if (next.width !== undefined) {
        win.innerWidth = next.width;
        visualViewport.width = next.width;
      }
      if (next.innerHeight !== undefined) {
        win.innerHeight = next.innerHeight;
      }
      if (next.visualHeight !== undefined) {
        visualViewport.height = next.visualHeight;
      }
      dispatch(vvListeners, 'resize');
      dispatch(winListeners, 'resize');
    },
    rotate(next: { width: number; height: number }) {
      win.innerWidth = next.width;
      win.innerHeight = next.height;
      visualViewport.width = next.width;
      visualViewport.height = next.height;
      dispatch(winListeners, 'orientationchange');
    },
  };
}

describe('isEditableTextElement', () => {
  it('returns true for text inputs, textareas, and contenteditable elements', () => {
    expect(isEditableTextElement(makeElement('INPUT'))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'text' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'search' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'password' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'email' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'url' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'tel' }))).toBe(true);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'number' }))).toBe(true);
    expect(isEditableTextElement(makeElement('TEXTAREA'))).toBe(true);
    expect(isEditableTextElement(makeElement('DIV', { isContentEditable: true }))).toBe(true);
    expect(isEditableTextElement(makeElement('DIV', { attributes: { contenteditable: 'true' } }))).toBe(true);
    expect(isEditableTextElement(makeElement('DIV', { attributes: { contenteditable: '' } }))).toBe(true);
  });

  it('excludes non-text inputs, disabled/readonly inputs, and non-editable elements', () => {
    const excludedTypes = ['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color', 'reset', 'hidden'];
    for (const type of excludedTypes) {
      expect(isEditableTextElement(makeElement('INPUT', { type }))).toBe(false);
    }
    expect(isEditableTextElement(makeElement('INPUT', { type: 'text', disabled: true }))).toBe(false);
    expect(isEditableTextElement(makeElement('INPUT', { type: 'text', readOnly: true }))).toBe(false);
    expect(isEditableTextElement(makeElement('TEXTAREA', { readOnly: true }))).toBe(false);
    expect(isEditableTextElement(makeElement('BUTTON'))).toBe(false);
    expect(isEditableTextElement(makeElement('DIV'))).toBe(false);
    expect(isEditableTextElement(null)).toBe(false);
  });
});

describe('createMobileKeyboardController (useMobileKeyboardVisible)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides mobile nav when focusing a text input on mobile and restores after blur debounce', () => {
    const env = createMockEnvironment({ width: 390, height: 450 });
    const changes: boolean[] = [];
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange: (v) => changes.push(v),
    });

    const addressInput = makeElement('INPUT', { type: 'text' });
    expect(controller.getVisible()).toBe(false);

    env.focus(addressInput);
    expect(controller.getVisible()).toBe(true);
    expect(changes).toEqual([true]);

    env.blur(null);
    // Still hidden before debounce completes
    vi.advanceTimersByTime(KEYBOARD_BLUR_DEBOUNCE_MS - 20);
    expect(controller.getVisible()).toBe(true);

    // Restores once blur debounce completes
    vi.advanceTimersByTime(20);
    expect(controller.getVisible()).toBe(false);
    expect(changes).toEqual([true, false]);

    controller.destroy();
  });

  it('ignores non-text inputs like checkboxes on /words', () => {
    const env = createMockEnvironment({ width: 390, height: 844 });
    const onChange = vi.fn();
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange,
    });

    const checkbox = makeElement('INPUT', { type: 'checkbox' });
    const radio = makeElement('INPUT', { type: 'radio' });
    const range = makeElement('INPUT', { type: 'range' });

    env.focus(checkbox);
    env.focus(radio);
    env.focus(range);

    expect(controller.getVisible()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    controller.destroy();
  });

  it('prevents bottom-bar flicker during focus handoff between adjacent text inputs', () => {
    const env = createMockEnvironment({ width: 390, height: 450 });
    const changes: boolean[] = [];
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange: (v) => changes.push(v),
    });

    const deviceAddress = makeElement('INPUT', { type: 'text' });
    const pairingCode = makeElement('INPUT', { type: 'password' });

    env.focus(deviceAddress);
    expect(controller.getVisible()).toBe(true);

    // Simulate mobile touch handoff where blur fires with relatedTarget=null before next input focuses
    env.blur(null);
    vi.advanceTimersByTime(50);
    env.focus(pairingCode);
    vi.advanceTimersByTime(KEYBOARD_BLUR_DEBOUNCE_MS);

    expect(controller.getVisible()).toBe(true);
    // Never flickered to false
    expect(changes).toEqual([true]);

    controller.destroy();
  });

  it('detects viewport shrink via visualViewport/innerHeight and restores nav when viewport height restores', () => {
    const env = createMockEnvironment({ width: 390, height: 844 });
    const changes: boolean[] = [];
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange: (v) => changes.push(v),
    });

    const input = makeElement('INPUT', { type: 'search' });
    env.focus(input);
    env.resizeViewport({ innerHeight: 450, visualHeight: 450 });
    expect(controller.getVisible()).toBe(true);

    // Android hardware/system keyboard dismiss restores viewport height while input stays focused
    env.resizeViewport({ innerHeight: 844, visualHeight: 844 });
    expect(controller.getVisible()).toBe(false);
    expect(changes).toEqual([true, false]);

    // Opening keyboard again via visualViewport shrink hides nav again
    env.resizeViewport({ innerHeight: 844, visualHeight: 500 });
    expect(controller.getVisible()).toBe(true);
    expect(changes).toEqual([true, false, true]);

    controller.destroy();
  });

  it('resets baseline height on orientation changes and route transitions', () => {
    const env = createMockEnvironment({ width: 390, height: 844 });
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange: () => {},
    });

    // Rotating to landscape (740x390) should reset baseline to 390 and NOT falsely trigger keyboard mode
    env.rotate({ width: 740, height: 390 });
    expect(controller.getVisible()).toBe(false);

    // Focus input, then simulate route transition where input unmounts and controller resets
    const input = makeElement('INPUT', { type: 'text' });
    env.focus(input);
    expect(controller.getVisible()).toBe(true);

    env.doc.activeElement = null;
    controller.reset();
    expect(controller.getVisible()).toBe(false);

    controller.destroy();
  });

  it('never activates on desktop viewports (>= 768px)', () => {
    const env = createMockEnvironment({ width: 1280, height: 800 });
    const onChange = vi.fn();
    const controller = createMobileKeyboardController({
      win: env.win,
      doc: env.doc,
      onChange,
    });

    const input = makeElement('INPUT', { type: 'text' });
    env.focus(input);
    env.resizeViewport({ innerHeight: 500, visualHeight: 500 });

    expect(controller.getVisible()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();

    controller.destroy();
  });
});

describe('Mobile keyboard shell wiring and CSS safeguards', () => {
  it('wires useMobileKeyboardVisible and non-interactive hiding in src/App.tsx while preserving /study and desktop', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    expect(appSource).toContain('useMobileKeyboardVisible(location.pathname)');
    expect(appSource).toContain('const hideMobileNav = !isStudy && isMobileKeyboardVisible;');
    expect(appSource).toContain("document.documentElement.setAttribute('data-mobile-keyboard-open', 'true')");
    expect(appSource).toContain('data-mobile-keyboard-open={hideMobileNav ? \'true\' : undefined}');
    expect(appSource).toContain('pointer-events-none invisible');
    expect(appSource).toContain('motion-reduce:transition-none');
  });

  it('zeros --mobile-nav-height under mobile media query in src/index.css and keeps reduced-motion guard', () => {
    const cssSource = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf-8');
    expect(cssSource).toContain('--mobile-nav-height: 3.5rem;');
    expect(cssSource).toContain("@media (max-width: 767px)");
    expect(cssSource).toContain(":root[data-mobile-keyboard-open='true']");
    expect(cssSource).toContain('--mobile-nav-height: 0px;');
    expect(cssSource).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
