import React from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);

  React.useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setDismissed(false);
    };
    const handleInstalled = () => {
      setDeferredPrompt(null);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const showBrowserPrompt = async () => {
    if (installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
    } catch {
      // Browser prompt events are single-use; discard a rejected/cancelled event.
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <aside
      aria-label="Install application"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-40 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-sky-800 bg-slate-900 p-4 shadow-2xl"
    >
      <button
        type="button"
        aria-label="Dismiss install prompt"
        className="absolute right-2 top-2 rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        onClick={() => setDismissed(true)}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      <p className="pr-6 font-semibold text-slate-100">Train anywhere</p>
      <p className="mt-1 text-sm text-slate-400">
        Install the app for quick access and offline training.
      </p>
      <button
        type="button"
        className="btn-primary mt-4 w-full justify-center px-4 py-2"
        disabled={installing}
        onClick={() => void showBrowserPrompt()}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {installing ? 'Opening install prompt…' : 'Install app'}
      </button>
    </aside>
  );
}
