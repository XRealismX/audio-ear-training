import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

describe('ErrorBoundary', () => {
  it('explains the failure and can retry the failed view without clearing local data', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    function FragileView() {
      if (shouldThrow) throw new Error('View failed');
      return <p>Training view restored</p>;
    }

    render(
      <ErrorBoundary>
        <FragileView />
      </ErrorBoundary>
    );

    expect(screen.getByRole('heading', { name: 'This view could not load' })).toBeVisible();
    expect(screen.getByText(/saved training data has not been deleted/i)).toBeVisible();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Training view restored')).toBeVisible();
  });
});
