import React from 'react';
import { useLocation } from 'react-router-dom';
import { WifiOff } from 'lucide-react';

export function NetworkStatus() {
  const { pathname } = useLocation();
  const [isOnline, setIsOnline] = React.useState(() => navigator.onLine);

  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline || pathname === '/offline') return null;

  return (
    <aside
      aria-label="Offline status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-40 flex max-w-sm items-center gap-3 rounded-lg border border-amber-700/60 bg-amber-950 px-4 py-3 text-sm text-amber-100 shadow-xl"
      role="note"
    >
      <WifiOff className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
      You&apos;re offline. Training data saved locally.
    </aside>
  );
}
