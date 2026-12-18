import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { RouteAnnouncer } from './RouteAnnouncer';

describe('RouteAnnouncer', () => {
  it('announces navigation and moves focus to the new page heading', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <RouteAnnouncer />
        <div id="main-content">
          <Routes>
            <Route
              path="/settings"
              element={
                <main>
                  <h1>Settings</h1>
                  <Link to="/module/eq">Open EQ</Link>
                </main>
              }
            />
            <Route
              path="/module/eq"
              element={
                <main>
                  <h1>EQ Trainer</h1>
                </main>
              }
            />
          </Routes>
        </div>
      </MemoryRouter>
    );

    expect(await screen.findByText('Settings page loaded')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Settings' })).toHaveFocus());
    expect(document.title).toBe('Settings · Audio Ear Training');

    await user.click(screen.getByRole('link', { name: 'Open EQ' }));
    expect(await screen.findByText('EQ Trainer page loaded')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'EQ Trainer' })).toHaveFocus());
    expect(document.title).toBe('EQ Trainer · Audio Ear Training');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main-content'
    );
  });
});
