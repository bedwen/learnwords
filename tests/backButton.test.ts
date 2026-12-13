import { describe, it, expect, vi } from 'vitest';
import {
  createBackButtonStack,
  resolveHardwareBack,
  type BackButtonHandler,
} from '../src/context/BackButtonContext';

function refOf(handler: BackButtonHandler) {
  return { current: handler };
}

describe('BackButtonContext LIFO stack & hardware Back resolution', () => {
  it('invokes registered handlers in strict LIFO order (Modal -> batch selection -> active folder)', () => {
    const stack = createBackButtonStack();
    const events: string[] = [];

    let unregisterFolder: (() => void) | null = null;
    let unregisterSelection: (() => void) | null = null;
    let unregisterModal: (() => void) | null = null;

    unregisterFolder = stack.push(
      refOf(() => {
        events.push('exit-folder');
        unregisterFolder?.();
      })
    );
    unregisterSelection = stack.push(
      refOf(() => {
        events.push('clear-selection');
        unregisterSelection?.();
      })
    );
    unregisterModal = stack.push(
      refOf(() => {
        events.push('close-modal');
        unregisterModal?.();
      })
    );

    const navigate = vi.fn();
    const minimizeApp = vi.fn();

    // 1st Back: closes modal
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(events).toEqual(['close-modal']);
    expect(navigate).not.toHaveBeenCalled();
    expect(minimizeApp).not.toHaveBeenCalled();

    // 2nd Back: clears batch selection
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(events).toEqual(['close-modal', 'clear-selection']);
    expect(navigate).not.toHaveBeenCalled();

    // 3rd Back: exits open folder
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(events).toEqual(['close-modal', 'clear-selection', 'exit-folder']);
    expect(navigate).not.toHaveBeenCalled();

    // 4th Back: navigates router history on non-root route
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(navigate).toHaveBeenCalledWith(-1);
    expect(minimizeApp).not.toHaveBeenCalled();

    // 5th Back: minimizes app on root route `/`
    resolveHardwareBack({
      stack,
      pathname: '/',
      canGoBack: false,
      historyLength: 1,
      navigate,
      minimizeApp,
    });
    expect(minimizeApp).toHaveBeenCalledTimes(1);
  });

  it('falls back to navigating to / when on a non-root route with no history', () => {
    const stack = createBackButtonStack();
    const navigate = vi.fn();
    const minimizeApp = vi.fn();

    resolveHardwareBack({
      stack,
      pathname: '/statistics',
      canGoBack: false,
      historyLength: 1,
      navigate,
      minimizeApp,
    });

    expect(navigate).toHaveBeenCalledWith('/', { replace: true });
    expect(minimizeApp).not.toHaveBeenCalled();
  });

  it('skips handlers that return false and falls through to the next LIFO handler', () => {
    const stack = createBackButtonStack();
    const fallback = vi.fn();

    stack.push(refOf(fallback));
    stack.push(refOf(() => false));

    const handled = stack.dispatch();
    expect(handled).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('minimizes app on /home root route when stack is empty', () => {
    const stack = createBackButtonStack();
    const navigate = vi.fn();
    const minimizeApp = vi.fn();

    resolveHardwareBack({
      stack,
      pathname: '/home',
      canGoBack: true,
      historyLength: 2,
      navigate,
      minimizeApp,
    });

    expect(navigate).not.toHaveBeenCalled();
    expect(minimizeApp).toHaveBeenCalledTimes(1);
  });
});
