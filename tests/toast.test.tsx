import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ToastContainer } from '../src/components/ui/Toast';
import { ToastProvider, useToast, TOAST_DURATION_MS, TOAST_ACTION_DURATION_MS } from '../src/context/ToastContext';
import { ErrorBoundary, ErrorFallback } from '../src/components/ui/ErrorBoundary';

describe('ToastContainer', () => {
  it('renders nothing but the container when there are no toasts', () => {
    const html = renderToStaticMarkup(<ToastContainer toasts={[]} onDismiss={() => {}} />);
    expect(html).toContain('fixed bottom-[calc(var(--mobile-nav-height)+0.75rem+env(safe-area-inset-bottom,0px))]');
    expect(html).toContain('md:bottom-6');
    expect(html).toContain('md:right-6');
    expect(html).not.toContain('data-toast-type');
  });

  it('renders each toast with its message, type indicator and dismiss button', () => {
    const html = renderToStaticMarkup(
      <ToastContainer
        toasts={[
          { id: 1, type: 'success', message: 'Word added.' },
          { id: 2, type: 'error', message: 'Failed to delete word.' },
          { id: 3, type: 'info', message: 'Heads up.' },
        ]}
        onDismiss={() => {}}
      />,
    );
    expect(html).toContain('Word added.');
    expect(html).toContain('Failed to delete word.');
    expect(html).toContain('Heads up.');
    expect(html).toContain('bg-recall-good');
    expect(html).toContain('bg-destructive');
    expect(html).toContain('bg-recall-easy');
    expect(html).toContain('role="alert"');
    expect(html.match(/aria-label="Dismiss notification"/g)).toHaveLength(3);
  });

  it('renders an optional action button alongside the dismiss button when toast.action is provided', () => {
    const html = renderToStaticMarkup(
      <ToastContainer
        toasts={[
          {
            id: 1,
            type: 'success',
            message: '"ephemeral" moved to Trash.',
            action: { label: 'Undo', onClick: () => {} },
          },
        ]}
        onDismiss={() => {}}
      />,
    );
    expect(html).toContain('&quot;ephemeral&quot; moved to Trash.');
    expect(html).toContain('>Undo<');
    expect(html).toContain('min-h-[44px]');
    expect(html).toContain('aria-label="Dismiss notification"');
  });

  it('anchors toasts below the mobile study top bar when isStudyRoute is true while keeping desktop bottom-right placement', () => {
    const html = renderToStaticMarkup(
      <ToastContainer
        toasts={[{ id: 1, type: 'success', message: 'Word updated' }]}
        onDismiss={() => {}}
        isStudyRoute
      />,
    );
    expect(html).toContain('data-placement="study"');
    expect(html).toContain('top-[calc(4.75rem+env(safe-area-inset-top,0px))]');
    expect(html).toContain('md:bottom-6');
    expect(html).not.toContain('--mobile-nav-height');
  });
});

describe('ToastProvider / useToast', () => {
  it('uses a 3.5 second default duration and 5 second duration for toasts with an action', () => {
    expect(TOAST_DURATION_MS).toBe(3500);
    expect(TOAST_ACTION_DURATION_MS).toBe(5000);
  });

  it('exposes success, error and info helpers inside the provider', () => {
    let api: ReturnType<typeof useToast> | null = null;
    function Probe() {
      api = useToast();
      return null;
    }
    renderToStaticMarkup(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );
    expect(api).not.toBeNull();
    expect(typeof api!.success).toBe('function');
    expect(typeof api!.error).toBe('function');
    expect(typeof api!.info).toBe('function');
  });

  it('throws a clear error when used outside the provider', () => {
    function Probe() {
      useToast();
      return null;
    }
    expect(() => renderToStaticMarkup(<Probe />)).toThrow('useToast must be used within a ToastProvider');
  });

  it('automatically uses study toast placement when rendered inside a Router on /study', () => {
    const studyHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/study']}>
        <ToastProvider>
          <div />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(studyHtml).toContain('data-placement="study"');

    const homeHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <div />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(homeHtml).toContain('data-placement="default"');
  });
});

describe('ErrorBoundary', () => {
  it('switches to error state when a child throws', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });
  });

  it('renders children when there is no error', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary>
        <p>Healthy content</p>
      </ErrorBoundary>,
    );
    expect(html).toContain('Healthy content');
  });

  it('renders a calm fallback with recovery actions', () => {
    const html = renderToStaticMarkup(<ErrorFallback />);
    expect(html).toContain('Something went wrong');
    expect(html).toContain('Reload Application');
    expect(html).toContain('Go to Home');
    expect(html).toContain('bg-card');
  });
});
