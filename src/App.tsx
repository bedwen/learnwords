import { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Home as HomeIcon,
  BookOpen,
  GraduationCap,
  BarChart3,
  Database,
} from 'lucide-react';
import logo from './assets/logo.png';
import logoDark from './assets/logo-dark.png';
import { Words } from './pages/Words';
import { Study } from './pages/Study';
import { Home } from './pages/Home';
import { Statistics } from './pages/Statistics';
import { DataManagement } from './pages/DataManagement';
import { ThemeToggle } from './components/ui/ThemeToggle';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { SyncStatusNotice } from './components/ui/SyncStatusNotice';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { BackButtonProvider } from './context/BackButtonContext';
import { isLocalDatabaseInitialized, hydrateLocalDatabase } from './storage/syncHydrator';
import { checkAndMigrateDesktopData } from './storage/desktopMigration';
import { isMobileApp } from './platform';
import { useMobileKeyboardVisible } from './hooks/useMobileKeyboardVisible';
import {
  autoSync,
  createStudyAwareAutoSyncController,
  shouldNotifyAutoSyncFailure,
  type AutoSyncFailureCategory,
  type StudyAwareAutoSyncController,
} from './sync/autoSync';
import { cn } from './lib/utils';

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const isStudy = location.pathname.startsWith('/study');
  const isMobileKeyboardVisible = useMobileKeyboardVisible(location.pathname);
  const hideMobileNav = !isStudy && isMobileKeyboardVisible;
  const isStudyRef = useRef(isStudy);
  const syncControllerRef = useRef<StudyAwareAutoSyncController | null>(null);
  const toast = useToast();
  const [syncNotice, setSyncNotice] = useState<Extract<AutoSyncFailureCategory, 'auth' | 'merge'> | null>(null);

  useEffect(() => {
    isStudyRef.current = isStudy;
    syncControllerRef.current?.setIsStudy(isStudy);
  }, [isStudy]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (hideMobileNav) {
      document.documentElement.setAttribute('data-mobile-keyboard-open', 'true');
    } else {
      document.documentElement.removeAttribute('data-mobile-keyboard-open');
    }
    return () => {
      document.documentElement.removeAttribute('data-mobile-keyboard-open');
    };
  }, [hideMobileNav]);

  useEffect(() => {
    if (isMobileApp()) {
      const runAutoSync = async () => {
        try {
          const res = await autoSync();
          if (res.ran && res.result) {
            setSyncNotice(null);
            const hasChanges =
              (res.result.wordsAdded || 0) +
              (res.result.wordsUpdated || 0) +
              (res.result.wordsDeleted || 0) +
              (res.result.foldersAdded || 0) +
              (res.result.foldersUpdated || 0) +
              (res.result.foldersDeleted || 0) +
              (res.result.reviewsMerged || 0) > 0;
            if (hasChanges && res.summary && !isStudyRef.current) {
              toast.info(`Synced: ${res.summary}`);
            }
          } else if (shouldNotifyAutoSyncFailure(res)) {
            setSyncNotice(res.failureCategory === 'auth' ? 'auth' : 'merge');
          }
        } catch {
          // Unexpected errors are handled inside autoSync; keep offline/background crashes silent
        }
      };

      const controller = createStudyAwareAutoSyncController({
        initialIsStudy: isStudyRef.current,
        runSync: runAutoSync,
      });
      syncControllerRef.current = controller;

      const triggerAutoSync = () => {
        void controller.trigger();
      };

      async function initLocalStorage() {
        try {
          const initialized = await isLocalDatabaseInitialized();
          if (!initialized) {
            const isCapacitorWebView =
              typeof window !== 'undefined' &&
              (window.location.protocol === 'capacitor:' ||
                window.location.protocol === 'ionic:' ||
                ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
                  !window.location.port));
            if (!isCapacitorWebView) {
              await hydrateLocalDatabase();
            }
          }
        } catch {
          // Silently tolerate server offline; client continues standalone
        }
        // Trigger auto-sync once storage is ready (deferred automatically if currently on /study)
        triggerAutoSync();
      }

      initLocalStorage();

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          triggerAutoSync();
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('online', triggerAutoSync);
      return () => {
        syncControllerRef.current = null;
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('online', triggerAutoSync);
      };
    } else {
      // Desktop mode: one-time data rescue
      checkAndMigrateDesktopData().catch(() => {
        // Silently tolerate server offline; retry on next launch
      });
    }
  }, [toast]);


  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'relative flex items-center gap-2 px-3 h-14 text-sm font-medium transition-colors duration-150 border-b-2 -mb-px',
      isActive
        ? 'border-primary text-foreground font-semibold'
        : 'border-transparent text-muted-foreground hover:text-foreground'
    );

  const mobileNavLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'relative flex flex-col items-center justify-center flex-1 min-h-[3.5rem] py-1.5 px-1 text-[11px] font-medium transition-colors duration-150 touch-manipulation',
      isActive
        ? 'text-primary font-semibold'
        : 'text-muted-foreground active:text-foreground'
    );

  return (
    <div
      data-mobile-keyboard-open={hideMobileNav ? 'true' : undefined}
      className="min-h-[100dvh] bg-background text-foreground transition-colors duration-200 flex flex-col"
    >
        {syncNotice && !isStudy && (
          <SyncStatusNotice
            category={syncNotice}
            onFix={() => {
              setSyncNotice(null);
              navigate('/data');
            }}
            onDismiss={() => setSyncNotice(null)}
          />
        )}
        {/* Top Navigation Header (hidden on mobile during immersive /study sessions) */}
        <header
          className={cn(
            'bg-background border-b border-border sticky top-0 z-40 transition-colors duration-200 pt-[env(safe-area-inset-top,0px)]',
            isStudy && 'hidden md:block'
          )}
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between items-center h-14">
              <div className="flex items-center">
                <Link to="/" className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md touch-manipulation">
                  <img src={logo} alt="LearnWords" className="h-7 sm:h-8 w-auto dark:hidden" />
                  <img src={logoDark} alt="LearnWords" className="h-7 sm:h-8 w-auto hidden dark:block" />
                </Link>
              </div>

              {/* Desktop Navigation */}
              <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-1">
                <NavLink to="/" end className={navLinkClass}>
                  <HomeIcon className="h-4 w-4" />
                  <span>Home</span>
                </NavLink>
                <NavLink to="/words" className={navLinkClass}>
                  <BookOpen className="h-4 w-4" />
                  <span>Words</span>
                </NavLink>
                <NavLink to="/study" className={navLinkClass}>
                  <GraduationCap className="h-4 w-4" />
                  <span>Study</span>
                </NavLink>
                <NavLink to="/statistics" className={navLinkClass}>
                  <BarChart3 className="h-4 w-4" />
                  <span>Statistics</span>
                </NavLink>
                <NavLink to="/data" className={navLinkClass}>
                  <Database className="h-4 w-4" />
                  <span>Data</span>
                </NavLink>

                <div className="ml-3 pl-3 border-l border-border flex items-center">
                  <ThemeToggle />
                </div>
              </nav>

              {/* Mobile Header Right: Theme Toggle Only */}
              <div className="flex items-center md:hidden">
                <ThemeToggle />
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main
          className={cn(
            'w-full max-w-6xl mx-auto flex-1',
            isStudy
              ? 'px-0 py-0 md:px-6 lg:px-8 md:py-6'
              : 'px-4 sm:px-6 lg:px-8 py-4 md:py-8 pb-[calc(var(--mobile-nav-height)+1.75rem+env(safe-area-inset-bottom,0px))] md:pb-10'
          )}
        >
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/home" element={<Home />} />
              <Route path="/dashboard" element={<Navigate to="/" replace />} />
              <Route path="/words" element={<Words />} />
              <Route path="/study" element={<Study />} />
              <Route path="/statistics" element={<Statistics />} />
              <Route path="/data" element={<DataManagement />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
        </main>

        {/* Mobile Fixed Bottom Navigation Bar (hidden during immersive /study sessions and active soft keyboard) */}
        {!isStudy && (
          <nav
            aria-label="Mobile Navigation"
            aria-hidden={hideMobileNav || undefined}
            data-keyboard-hidden={hideMobileNav ? 'true' : 'false'}
            className={cn(
              'fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border flex items-stretch justify-around px-1 pb-[env(safe-area-inset-bottom,0px)] md:hidden transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none',
              hideMobileNav
                ? 'translate-y-full opacity-0 pointer-events-none invisible'
                : 'translate-y-0 opacity-100 pointer-events-auto visible'
            )}
          >
            <NavLink to="/" end className={mobileNavLinkClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0'
                    )}
                  />
                  <HomeIcon className="h-5 w-5 mb-0.5" />
                  <span className="leading-tight">Home</span>
                </>
              )}
            </NavLink>
            <NavLink to="/words" className={mobileNavLinkClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0'
                    )}
                  />
                  <BookOpen className="h-5 w-5 mb-0.5" />
                  <span className="leading-tight">Words</span>
                </>
              )}
            </NavLink>
            <NavLink to="/study" className={mobileNavLinkClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0'
                    )}
                  />
                  <GraduationCap className="h-5 w-5 mb-0.5" />
                  <span className="leading-tight">Study</span>
                </>
              )}
            </NavLink>
            <NavLink to="/statistics" className={mobileNavLinkClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0'
                    )}
                  />
                  <BarChart3 className="h-5 w-5 mb-0.5" />
                  <span className="leading-tight">Stats</span>
                </>
              )}
            </NavLink>
            <NavLink to="/data" className={mobileNavLinkClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0'
                    )}
                  />
                  <Database className="h-5 w-5 mb-0.5" />
                  <span className="leading-tight">Data</span>
                </>
              )}
            </NavLink>
          </nav>
        )}
      </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BackButtonProvider>
          <AppContent />
        </BackButtonProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;

