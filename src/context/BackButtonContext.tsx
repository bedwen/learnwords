import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

export type BackButtonHandler = () => boolean | void;

interface StackEntry {
  id: number;
  handlerRef: React.MutableRefObject<BackButtonHandler>;
}

export interface BackButtonController {
  push: (handlerRef: React.MutableRefObject<BackButtonHandler>) => () => void;
  dispatch: () => boolean;
}

/**
 * Creates a pure LIFO stack controller for Android hardware Back button handling.
 * Exported for unit testing.
 */
export function createBackButtonStack(): BackButtonController {
  let nextId = 1;
  const stack: StackEntry[] = [];

  return {
    push(handlerRef) {
      const id = nextId++;
      stack.push({ id, handlerRef });
      return () => {
        const index = stack.findIndex((entry) => entry.id === id);
        if (index !== -1) {
          stack.splice(index, 1);
        }
      };
    },
    dispatch() {
      for (let i = stack.length - 1; i >= 0; i--) {
        const result = stack[i].handlerRef.current();
        if (result !== false) {
          return true;
        }
      }
      return false;
    },
  };
}

interface BackButtonContextValue {
  registerHandler: (handlerRef: React.MutableRefObject<BackButtonHandler>) => () => void;
}

const noopUnregister = () => {};

const BackButtonContext = createContext<BackButtonContextValue>({
  registerHandler: () => noopUnregister,
});

export interface BackButtonResolutionDeps {
  stack: BackButtonController;
  pathname: string;
  canGoBack: boolean;
  historyLength: number;
  navigate: (to: number | string, options?: { replace?: boolean }) => void;
  minimizeApp: () => void;
}

/**
 * Resolves an Android hardware Back event in strict priority order:
 * 1. LIFO overlay / local-state stack (Modal -> batch selection -> active folder)
 * 2. React Router history navigation on non-root routes
 * 3. Minimize the Android app on root routes (`/` or `/home`)
 */
export function resolveHardwareBack({
  stack,
  pathname,
  canGoBack,
  historyLength,
  navigate,
  minimizeApp,
}: BackButtonResolutionDeps): void {
  if (stack.dispatch()) {
    return;
  }

  if (pathname !== '/' && pathname !== '/home') {
    if (canGoBack || historyLength > 1) {
      navigate(-1);
    } else {
      navigate('/', { replace: true });
    }
    return;
  }

  minimizeApp();
}

export function BackButtonProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const locationRef = useRef(location);
  locationRef.current = location;

  const stackRef = useRef<BackButtonController | null>(null);
  if (!stackRef.current) {
    stackRef.current = createBackButtonStack();
  }

  const registerHandler = useCallback(
    (handlerRef: React.MutableRefObject<BackButtonHandler>) => {
      return stackRef.current!.push(handlerRef);
    },
    []
  );

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;

    CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      resolveHardwareBack({
        stack: stackRef.current!,
        pathname: locationRef.current.pathname,
        canGoBack,
        historyLength: typeof window !== 'undefined' ? window.history.length : 1,
        navigate: (to, options) => {
          if (typeof to === 'number') {
            navigate(to);
          } else {
            navigate(to, options);
          }
        },
        minimizeApp: () => {
          if (typeof CapacitorApp.minimizeApp === 'function') {
            CapacitorApp.minimizeApp().catch(() => {
              CapacitorApp.exitApp();
            });
          } else {
            CapacitorApp.exitApp();
          }
        },
      });
    }).then((handle) => {
      if (cancelled) {
        handle.remove();
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      cancelled = true;
      listenerHandle?.remove();
    };
  }, [navigate]);

  return (
    <BackButtonContext.Provider value={{ registerHandler }}>
      {children}
    </BackButtonContext.Provider>
  );
}

/**
 * Registers a LIFO Android hardware Back button handler while `enabled` is true.
 * Safe to call outside `BackButtonProvider` (no-op fallback).
 */
export function useBackButtonHandler(enabled: boolean, handler: BackButtonHandler): void {
  const { registerHandler } = useContext(BackButtonContext);
  const handlerRef = useRef<BackButtonHandler>(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return registerHandler(handlerRef);
  }, [enabled, registerHandler]);
}
