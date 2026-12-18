import React from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { Headphones, Settings, Home, ChevronLeft, Menu } from 'lucide-react';
import { TRAINING_MODULES } from '../../module-meta';
import { clsx } from 'clsx';

export function Layout({ children }: { children?: React.ReactNode }) {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const sidebarRef = React.useRef<HTMLElement>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const handleDesktopChange = (event: MediaQueryListEvent) => {
      if (event.matches) setSidebarOpen(false);
    };
    desktopQuery.addEventListener('change', handleDesktopChange);
    return () => desktopQuery.removeEventListener('change', handleDesktopChange);
  }, []);

  React.useEffect(() => {
    if (!sidebarOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !sidebarRef.current) return;

      const focusable = Array.from(
        sidebarRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      if (
        event.shiftKey &&
        (activeElement === first || !sidebarRef.current.contains(activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (activeElement === last || !sidebarRef.current.contains(activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [sidebarOpen]);

  const navItems = [
    { path: '/', label: 'Dashboard', icon: Home },
    ...TRAINING_MODULES.map((module) => ({
      path: `/module/${module.id}`,
      label: module.shortName,
      icon: module.icon,
    })),
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        ref={sidebarRef}
        id="sidebar"
        className={clsx(
          'fixed lg:static inset-y-0 left-0 z-50 w-64 bg-slate-900 border-r border-slate-800',
          'transform transition-transform duration-200 ease-out',
          'flex flex-col',
          sidebarOpen
            ? 'visible translate-x-0'
            : 'invisible -translate-x-full lg:visible lg:translate-x-0'
        )}
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center justify-between px-4 border-b border-slate-800">
          <Link
            to="/"
            className="flex items-center gap-2 font-semibold text-lg"
            aria-label="Audio Ear Training Home"
          >
            <Headphones className="h-6 w-6 text-sky-400" />
            <span>Ear Training</span>
          </Link>
          <button
            ref={closeButtonRef}
            className="lg:hidden p-2 rounded-md hover:bg-slate-800"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Main">
          {navItems.map((item) => {
            const isActive =
              item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={clsx(
                  'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-sky-900/50 text-sky-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                )}
                onClick={() => setSidebarOpen(false)}
                aria-current={isActive ? 'page' : undefined}
              >
                <item.icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <Link
            to="/settings"
            className={clsx(
              'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
              location.pathname === '/settings'
                ? 'bg-sky-900/50 text-sky-300'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
            )}
            onClick={() => setSidebarOpen(false)}
          >
            <Settings className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            Settings
          </Link>
        </div>
      </aside>

      {/* Main content */}
      <main
        className="flex-1 lg:ml-0 min-w-0 flex flex-col"
        aria-hidden={sidebarOpen ? true : undefined}
      >
        {/* Mobile header */}
        <header className="lg:hidden h-16 bg-slate-900/80 backdrop-blur-sm border-b border-slate-800 flex items-center justify-between px-4">
          <button
            className="p-2 rounded-md hover:bg-slate-800"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            aria-controls="sidebar"
          >
            <Menu className="h-6 w-6" />
          </button>
          <span className="font-semibold text-lg">Ear Training</span>
          <div className="w-10" /> {/* Spacer */}
        </header>

        <div className="flex-1 p-4 lg:p-8 overflow-y-auto">{children ?? <Outlet />}</div>
      </main>
    </div>
  );
}
