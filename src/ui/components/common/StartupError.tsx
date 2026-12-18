import React from 'react';

interface StartupErrorProps {
  title: string;
  description: string;
  error: Error;
  retryLabel: string;
  isRetrying: boolean;
  onRetry: () => void;
}

export function StartupError({
  title,
  description,
  error,
  retryLabel,
  isRetrying,
  onRetry,
}: StartupErrorProps) {
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
      <div className="w-full max-w-lg rounded-xl border border-red-900/60 bg-slate-900 p-8 text-center">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">
          {title}
        </h1>
        <p className="mt-3 text-slate-300">{description}</p>
        <p role="alert" className="mt-4 rounded-lg bg-red-950/50 p-3 text-sm text-red-200">
          {error.message}
        </p>
        <button
          type="button"
          className="btn-primary mt-6 justify-center"
          disabled={isRetrying}
          onClick={onRetry}
        >
          {isRetrying ? 'Retrying…' : retryLabel}
        </button>
      </div>
    </main>
  );
}
