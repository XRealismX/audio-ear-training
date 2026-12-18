import { Link } from 'react-router-dom';
import { WifiOff } from 'lucide-react';

export function Offline() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-8 text-center">
        <WifiOff className="mx-auto h-12 w-12 text-sky-400" aria-hidden="true" />
        <h1 className="mt-5 text-3xl font-bold">Offline training</h1>
        <p className="mt-4 text-lg text-slate-200">
          You&apos;re offline. Training data saved locally.
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          Cached exercises and your calibration profiles remain available. Reconnect only when you
          want to update the app; no account or server is required.
        </p>
        <Link to="/" className="btn-primary mt-6 justify-center">
          Return to training
        </Link>
      </div>
    </main>
  );
}
