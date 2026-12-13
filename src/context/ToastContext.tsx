import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { ToastContainer, type ToastContainerProps } from '../components/ui/Toast';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastOptions {
  action?: ToastAction;
}

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  action?: ToastAction;
}

export interface ToastApi {
  success: (message: string, options?: ToastOptions) => void;
  error: (message: string, options?: ToastOptions) => void;
  info: (message: string, options?: ToastOptions) => void;
  dismiss: (id: number) => void;
}

export const TOAST_DURATION_MS = 3500;
export const TOAST_ACTION_DURATION_MS = 5000;

const ToastContext = createContext<ToastApi | null>(null);

function RouteAwareToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  const location = useLocation();
  const isStudyRoute = location.pathname.startsWith('/study');
  return <ToastContainer toasts={toasts} onDismiss={onDismiss} isStudyRoute={isStudyRoute} />;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const inRouter = useInRouterContext();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((type: ToastType, message: string, options?: ToastOptions) => {
    const id = nextId.current++;
    const action = options?.action;
    const duration = action ? TOAST_ACTION_DURATION_MS : TOAST_DURATION_MS;
    setToasts((prev) => [...prev, { id, type, message, ...(action ? { action } : {}) }]);
    timers.current.set(id, setTimeout(() => dismiss(id), duration));
  }, [dismiss]);

  // Clear pending timers when the provider unmounts
  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(() => ({
    success: (message, options) => show('success', message, options),
    error: (message, options) => show('error', message, options),
    info: (message, options) => show('info', message, options),
    dismiss,
  }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {inRouter ? (
        <RouteAwareToastContainer toasts={toasts} onDismiss={dismiss} />
      ) : (
        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
