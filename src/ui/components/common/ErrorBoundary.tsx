import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };
  private headingRef = React.createRef<HTMLHeadingElement>();

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('UI error boundary caught an error:', error, info);
    this.headingRef.current?.focus();
  }

  render() {
    if (this.state.error) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
          <div
            role="alert"
            className="w-full max-w-lg rounded-xl border border-red-900/60 bg-slate-900 p-8 text-center"
          >
            <h1 ref={this.headingRef} tabIndex={-1} className="text-2xl font-bold">
              This view could not load
            </h1>
            <p className="mt-3 text-slate-300">
              An unexpected error interrupted this page. Your saved training data has not been
              deleted.
            </p>
            <p className="mt-4 rounded-lg bg-red-950/50 p-3 text-sm text-red-200">
              {this.state.error.message}
            </p>
            <button
              type="button"
              className="btn-primary mt-6 justify-center"
              onClick={() => this.setState({ error: null })}
            >
              Try again
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
